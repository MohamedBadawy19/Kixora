import Dexie from 'dexie';

export const db = new Dexie('KixoraDB');

db.version(1).stores({
  sessions: '++id, date, status',
  kicks: '++id, session_id, timestamp, kick_type',
  profile: '++id',
  conversation: '++id, session_id, role, timestamp',
  session_notes: '++id, session_id',
});

// ─── SESSIONS ─────────────────────────────────────────────
export async function createSession() {
  const id = await db.sessions.add({
    date: new Date().toISOString(),
    status: 'active',
    duration_ms: 0,
    total_kicks: 0,
    acwr: null,
  });
  return id;
}

export async function endSession(session_id, duration_ms) {
  const kicks = await db.kicks.where('session_id').equals(session_id).toArray();
  const total = kicks.length;

  // Kick type breakdown
  const breakdown = { dollyo_chagi: 0, ap_chagi: 0, yeop_chagi: 0, dwi_chagi: 0 };
  let totalForce = 0;
  let correctZone = 0;

  kicks.forEach(k => {
    breakdown[k.kick_type] = (breakdown[k.kick_type] || 0) + 1;
    totalForce += k.peak_force_n || 0;
    if (k.zone_correct) correctZone++;
  });

  const avg_force = total > 0 ? Math.round(totalForce / total) : 0;
  const contact_accuracy = total > 0 ? Math.round((correctZone / total) * 100) : 0;

  // ACWR — Gabbett 2016
  const acwr = await computeACWR(session_id, total);

  await db.sessions.update(session_id, {
    status: 'completed',
    duration_ms,
    total_kicks: total,
    kick_breakdown: breakdown,
    avg_force_n: avg_force,
    contact_accuracy_pct: contact_accuracy,
    acwr,
  });

  return { total, breakdown, avg_force, contact_accuracy, acwr };
}

export async function getSessions(limit = 50) {
  return db.sessions.where('status').equals('completed')
    .reverse()
    .limit(limit)
    .toArray();
}

export async function getSessionById(id) {
  return db.sessions.get(id);
}

export async function getSessionKicks(session_id) {
  return db.kicks.where('session_id').equals(session_id).toArray();
}

// ─── KICKS ────────────────────────────────────────────────
export async function addKick(session_id, kickData) {
  const id = await db.kicks.add({
    session_id,
    timestamp: Date.now(),
    ...kickData,
  });
  return id;
}

// ─── ACWR (Gabbett 2016) ──────────────────────────────────
// Acute = current session kicks
// Chronic = 4-week rolling average of completed sessions
async function computeACWR(current_session_id, currentKicks) {
  const fourWeeksAgo = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString();
  const prevSessions = await db.sessions
    .where('status').equals('completed')
    .and(s => s.date > fourWeeksAgo)
    .toArray();

  if (prevSessions.length === 0) return null;

  const totalPrevKicks = prevSessions.reduce((sum, s) => sum + (s.total_kicks || 0), 0);
  const avgPerSession = totalPrevKicks / prevSessions.length;

  if (avgPerSession === 0) return null;
  return Math.round((currentKicks / avgPerSession) * 100) / 100;
}

// ─── TREND DATA ───────────────────────────────────────────
export async function getTrendData(kickType, n = 10) {
  const sessions = await db.sessions
    .where('status').equals('completed')
    .reverse()
    .limit(n)
    .toArray();

  return sessions.reverse().map(s => ({
    date: s.date.slice(0, 10),
    force: s.avg_force_n || 0,
    accuracy: s.contact_accuracy_pct || 0,
    kicks: s.kick_breakdown?.[kickType] || 0,
    total: s.total_kicks || 0,
    acwr: s.acwr,
  }));
}

// ─── PROFILE ──────────────────────────────────────────────
export async function getProfile() {
  const all = await db.profile.toArray();
  return all[0] || null;
}

export async function saveProfile(data) {
  const existing = await db.profile.toArray();
  if (existing.length > 0) {
    await db.profile.update(existing[0].id, data);
  } else {
    await db.profile.add(data);
  }
}

// ─── CONVERSATION MEMORY ──────────────────────────────────
export async function addConversationTurn(session_id, role, content) {
  await db.conversation.add({
    session_id,
    role,
    content,
    timestamp: Date.now(),
  });
}

export async function getRecentConversation(session_id, limit = 6) {
  return db.conversation
    .where('session_id').equals(session_id)
    .reverse()
    .limit(limit)
    .toArray()
    .then(turns => turns.reverse());
}

export async function getAllConversations() {
  return db.conversation.orderBy('timestamp').toArray();
}

// ─── SESSION NOTES (auto-generated AI notes) ──────────────
export async function saveSessionNote(session_id, note) {
  await db.session_notes.add({ session_id, note, timestamp: Date.now() });
}

export async function getSessionNote(session_id) {
  const notes = await db.session_notes.where('session_id').equals(session_id).toArray();
  return notes[0] || null;
}
