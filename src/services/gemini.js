// ─────────────────────────────────────────────────────────
// Gemini API wrapper for Kixora coaching AI
// Models (2026 free tier): gemini-2.5-flash, gemini-2.5-flash-lite
// Free limits: 15 req/min, no credit card needed
// ─────────────────────────────────────────────────────────

import { GoogleGenerativeAI } from '@google/generative-ai';
import { KICK_TYPES } from '../utils/metrics.js';

// 2026 free-tier models in fallback order
// gemini-2.5-flash = current primary free model
// gemini-2.5-flash-lite = lighter fallback if quota hit
const MODEL_FALLBACKS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',      // keep as last resort
];

// ─── KNOWLEDGE BASE (your validated chunks) ──────────────
const KNOWLEDGE_BASE = {
  dollyo_chagi: `
ROUNDHOUSE KICK — Striking surface: Instep.
Hip rotation MUST precede knee extension. (Gavagan & Sayers 2017, PLOS ONE PMC5571909)
Effective mass: 20.12% of body mass. (Wasik et al. 2024, Appl Sci 14:2339)
Pivot foot rotates 135–180 degrees on ball of foot.
ERRORS: Early knee extension = hip rotation delay. Wrong zone (ball instead of instep) = insufficient hip rotation.
  `,
  ap_chagi: `
FRONT KICK — Striking surface: Ball of foot, toes pulled back.
Uses proximal-to-distal energy transfer — most efficient energy transfer of all basic kicks.
(Frontiers in Physiology 2025, DOI:10.3389/fphys.2025.1708748)
ERRORS: Instep fires instead of ball = toes not pulled back. No chamber = power lost.
  `,
  yeop_chagi: `
SIDE KICK — Striking surface: Foot blade / outer edge.
Body must rotate 90° before extension — NOT simultaneously.
Highest impact force: 9015 N max. Effective mass: 73.09%. (Wasik et al. 2024; Corcoran et al. 2024)
If force not clearly higher than roundhouse for same athlete = technique error.
ERRORS: Rotating + extending simultaneously = power loss. (Frontiers in Physiology 2025)
  `,
  dwi_chagi: `
BACK KICK — Striking surface: Heel.
Turning motion generates power. Balance loss after kick = technique failure.
Kicking leg stays CLOSE to supporting leg during chamber.
ERRORS: Forefoot fires = thrust angled down instead of straight back. Erratic post-kick = balance failure.
  `,
  general: `
FORCE BENCHMARKS (Corcoran et al. 2024, Sports Basel 12:74):
Full literature range: 122 N to 9015 N across all levels.
Black belt roundhouse avg: 1547 ± 530 N. (Gavagan & Sayers 2017)
TRAINING LOAD: ACWR 0.8–1.3 = optimal adaptation zone. ACWR > 1.5 = injury risk. (Gabbett 2016, Br J Sports Med 50:273)
COACHING RULES:
- Force up + Accuracy down = power masking technique error, rebuild form first
- Accuracy up + Force flat = technique improving, add strength work
- Both stagnant 3+ sessions = plateau, change drills or deload
- Force high + wrong zone = power not channeled correctly
  `,
};

function getApiKey() {
  return localStorage.getItem('kixora_gemini_key') || '';
}

function buildKnowledge(kickTypes) {
  const chunks = [KNOWLEDGE_BASE.general];
  const seen = new Set();
  kickTypes.forEach(kt => {
    if (KNOWLEDGE_BASE[kt] && !seen.has(kt)) {
      chunks.push(KNOWLEDGE_BASE[kt]);
      seen.add(kt);
    }
  });
  return chunks.join('\n\n---\n\n');
}

// ─── Try models in fallback order ────────────────────────
async function generateWithFallback(apiKey, prompt) {
  const genAI = new GoogleGenerativeAI(apiKey);
  let lastError = null;

  for (const modelName of MODEL_FALLBACKS) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const result = await model.generateContent(prompt);
      console.log(`[Kixora] Used model: ${modelName}`);
      return result.response.text();
    } catch (e) {
      const is429 = e.message?.includes('429') || e.message?.includes('quota');
      const is404 = e.message?.includes('404') || e.message?.includes('not found');
      if (is429 || is404) {
        console.warn(`[Kixora] ${modelName} quota/unavailable, trying fallback...`);
        lastError = e;
        continue;
      }
      throw e; // bad key, network → bubble up immediately
    }
  }
  throw lastError || new Error('All Gemini models exhausted quota');
}

// ─── POST-SESSION AUTO NOTE ───────────────────────────────
export async function generateSessionNote(sessionData, kicks) {
  const apiKey = getApiKey();
  if (!apiKey) return null;

  const kickTypes = [...new Set(kicks.map(k => k.kick_type))];
  const knowledge = buildKnowledge(kickTypes);

  const breakdown = {};
  kicks.forEach(k => {
    if (!breakdown[k.kick_type]) breakdown[k.kick_type] = { count: 0, correct: 0, force: [] };
    breakdown[k.kick_type].count++;
    if (k.zone_correct) breakdown[k.kick_type].correct++;
    if (k.peak_force_n) breakdown[k.kick_type].force.push(k.peak_force_n);
  });

  const breakdownText = Object.entries(breakdown).map(([kt, d]) => {
    const label = KICK_TYPES[kt]?.fullName || kt;
    const acc = Math.round((d.correct / d.count) * 100);
    const avgF = d.force.length > 0 ? Math.round(d.force.reduce((a, b) => a + b) / d.force.length) : 0;
    return `${label}: ${d.count} kicks, ${acc}% accuracy, avg force ${avgF}N`;
  }).join('\n');

  const prompt = `You are Kixora, an AI taekwondo coaching assistant. Generate a SHORT post-session coaching note.

SESSION DATA:
Total kicks: ${sessionData.total_kicks}
Duration: ${Math.round((sessionData.duration_ms || 0) / 60000)} min
Contact accuracy: ${sessionData.contact_accuracy_pct}%
Avg force: ${sessionData.avg_force_n}N
ACWR: ${sessionData.acwr ?? 'N/A'}

KICK BREAKDOWN:
${breakdownText}

BIOMECHANICS KNOWLEDGE:
${knowledge}

RULES:
1. Maximum 4 bullet points. Each bullet: 1 sentence max.
2. Start with the biggest issue OR biggest win.
3. Be specific, mention the kick type and the actual problem.
4. End with ONE goal for next session.
5. Write like a coach talking to an athlete, not a report.
6. NO generic phrases like great job or keep it up.

Format:
bullet [observation]
bullet [observation]
bullet [observation]
goal Next session: [specific goal]`;

  try {
    return await generateWithFallback(apiKey, prompt);
  } catch (e) {
    console.error('Gemini error (all models failed):', e.message);
    return null;
  }
}

// ─── CONVERSATIONAL CHAT ─────────────────────────────────
export async function chatWithCoach(userMessage, sessionData, recentHistory, kicks) {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('NO_API_KEY');

  const kickTypes = kicks ? [...new Set(kicks.map(k => k.kick_type))] : [];
  const knowledge = buildKnowledge(kickTypes.length > 0 ? kickTypes : Object.keys(KICK_TYPES));

  const historyText = recentHistory.map(t =>
    `${t.role === 'user' ? 'Athlete' : 'Coach'}: ${t.content}`
  ).join('\n');

  const sessionText = sessionData
    ? `Current session: ${sessionData.total_kicks || 0} kicks, ${sessionData.contact_accuracy_pct || 0}% accuracy, ${sessionData.avg_force_n || 0}N avg force, ACWR: ${sessionData.acwr ?? 'N/A'}`
    : 'No active session data.';

  const prompt = `You are Kixora, a taekwondo AI coach. Analyze sensor data from a smart training sock and give specific, science-based coaching.

RULES:
- Be concise: max 3-4 sentences per response.
- Be specific: reference the actual kick type and actual data.
- No generic advice. Ground everything in the data or knowledge base.
- Sound like a real coach, not a data report.

${sessionText}

BIOMECHANICS KNOWLEDGE:
${knowledge}

RECENT CONVERSATION:
${historyText || 'None yet.'}

Athlete: ${userMessage}
Coach:`;

  return await generateWithFallback(apiKey, prompt);
}
