# KIXORA — Team Reference Document
### Sensor-Based Taekwondo Training Assistant · Assistive Technology Project

> **How to use this doc:** Read top to bottom once. After that, use it as a lookup reference. Every feature has: what it does → why we built it → what paper it's from → where it lives in the code.

---

## 1. What is Kixora?

Kixora is a mobile web app (PWA) that connects to a **smart training sock** worn during taekwondo practice. The sock has sensors that measure every kick in real-time. The app classifies the kick type, measures how good the contact was, tracks your training load over weeks, and gives you AI coaching notes after every session — automatically, without you asking.

**The "assistive" angle for the course:**
Most athletes cannot afford a biomechanics lab or a personal coach with sensor equipment. Kixora brings clinical-grade kick analysis to any athlete with a phone. That's what makes it assistive technology.

---

## 2. Hardware — The Smart Sock

### Sensor positions

| Sensor | Position | What it measures |
|--------|----------|-----------------|
| **FSR (Force Sensing Resistor)** | **Dorsal (top) of foot**, mid-foot | Impact force in Newtons when foot strikes a target |
| **Piezo B** | Ball of foot — plantar (sole), front | Vibration when ball of foot makes contact |
| **Piezo I** | Instep — plantar (sole), middle | Vibration when instep makes contact |
| **Piezo H** | Heel — plantar (sole), back | Vibration when heel makes contact |
| **ESP32-S3** | Inside sock casing | Reads sensors, sends data via BLE to phone |

> **Why FSR on top (dorsal)?** When the foot strikes a target, reaction force travels through the foot. The FSR on the dorsal surface captures this transmitted force. The piezos on the sole capture which *part* of the foot made contact via vibration.

### BLE Packet (what ESP32 sends to the phone)

```json
{"f": 1420, "d": 84, "b": 45, "i": 890, "h": 12}
```

| Field | Meaning | Unit |
|-------|---------|------|
| `f` | Peak force from FSR | Newtons (N) |
| `d` | Kick event duration | Milliseconds (ms) |
| `b` | Ball piezo amplitude | Raw ADC 0–4095 |
| `i` | Instep piezo amplitude | Raw ADC 0–4095 |
| `h` | Heel piezo amplitude | Raw ADC 0–4095 |

**No ML on the ESP32.** The device sends raw numbers. The app does all classification.

---

## 3. Feature 1 — Kick Classification (No ML)

### What it does
Given raw piezo readings from one kick event, the app determines which of 4 kick types was performed and how cleanly.

### Why no ML?
Each kick type has a **defined striking surface** in the literature. The dominant piezo sensor tells us which foot part hit — that IS the kick type. No model needed, fully deterministic, fully explainable.

### The formula

```
confidence = max(b, i, h) / (b + i + h) × 100

dominance < 55%  → Yeop Chagi (blade distributes signal evenly)
instep (i) wins   → Dollyo Chagi (roundhouse)
ball   (b) wins   → Ap Chagi (front kick)
heel   (h) wins   → Dwi Chagi (back kick)
```

### What confidence means
- **90%** → instep fired 90% of total → very clean roundhouse ✓
- **55%** → instep 55%, ball 35% → messy, imprecise contact ✗
- **< 55%** → no clear dominant → Yeop Chagi (blade)

### Kick → Zone mapping (literature basis)

| Kick | Striking surface | Source |
|------|-----------------|--------|
| Dollyo Chagi (roundhouse) | **Instep** | Bercades et al. 2023; Wikipedia TKD |
| Ap Chagi (front kick) | **Ball of foot** | Blue Dragon TKD; Wikipedia TKD |
| Dwi Chagi (back kick) | **Heel** | Taekwondo Preschool; Wikipedia TKD |
| Yeop Chagi (side kick) | **Blade** (outer edge, no single sensor) | Wasik et al. 2024, *Appl Sci* 14:2339 |

**Code:** `src/utils/metrics.js` → `classifyKick(rawPiezos)`

---

## 4. Feature 2 — Contact Quality / Accuracy

### What it does
After classification, we determine if the kick had clean, precise contact.

### Definition
```
zone_correct = true  if confidence > 60%  (one zone clearly led)
zone_correct = false if confidence ≤ 60%  (signal spread = imprecise)

Session contact quality % = correct_kicks / total_kicks × 100
```

### Why it matters
A clean Dollyo Chagi fires **only** the instep. If ball and instep fire equally, hip rotation was insufficient and the contact point drifted. Tracking this over sessions shows real technique improvement.

> "The striking surface of the roundhouse kick is the instep; deviation from this contact zone indicates kinematic errors in hip rotation sequencing." — Gavagan & Sayers 2017, *PLOS ONE* PMC5571909.

---

## 5. Feature 3 — Impact Force

### What it does
Displays peak force per kick (N) on a live circular gauge, tracks session peak and rolling average.

### Literature benchmarks

| Level | Force Range | Source |
|-------|------------|--------|
| All kicks, all levels | 122 N – 9,015 N | Corcoran et al. 2024, *Sports (Basel)* 12:74 |
| Black belt roundhouse average | 1,547 ± 530 N | Gavagan & Sayers 2017 |
| Side kick max recorded | 9,015 N | Wasik et al. 2024 |

**Impulse** is also computed: `Impulse (N·ms) = force × duration`. Captures "push-through" quality. Source: Corcoran et al. 2024.

**Code:** `src/components/ForceGauge.jsx` (display) · `src/db/index.js` → `endSession()` (stored averages)

---

## 6. Feature 4 — Fatigue Index

### What it does
After 10+ kicks, computes a fatigue index and shows a warning if force is dropping.

### Formula
```
Fatigue Index = (avg of last 5 kick forces / session peak force) × 100

If Fatigue Index < 85% → show warning banner
```

> "Contact accuracy decreases before peak force, making it an earlier fatigue indicator." — Moreira et al. 2022, *J. Strength Cond. Res.*

**Code:** `src/utils/metrics.js` → `computeFatigueIndex(kicks)`

---

## 7. Feature 5 — ACWR (Injury Risk Monitor)

### What it does
After each session, computes the Acute:Chronic Workload Ratio and shows a risk zone badge.

### Formula
```
Acute  = kicks in current session
Chronic = avg kicks/session over last 28 days

ACWR = Acute / Chronic
```

### Risk zones

| ACWR | Zone | Color | Meaning |
|------|------|-------|---------|
| < 0.8 | Underloaded | Blue | Training too little |
| 0.8 – 1.3 | **Optimal** | Green | Sweet spot for gains |
| 1.3 – 1.5 | Caution | Yellow | Monitor carefully |
| > 1.5 | **High Risk** | Red | Injury risk |

> "An ACWR greater than 1.5 is associated with substantially increased injury risk." — Gabbett TJ. 2016. *Br J Sports Med* 50(5):273–280.

Applying Gabbett's framework to TKD kick-sport sensor data is **novel** — not done in prior TKD literature.

**Code:** `src/db/index.js` → `computeACWR()` · `src/utils/metrics.js` → `getACWRZone(acwr)`

---

## 8. Feature 6 — Live Training HUD

| Element | Description |
|---------|-------------|
| Circular force gauge | Ring fills per kick force vs 3000N max. Session peak shown as faint outer ring. |
| Foot zone map | SVG foot with 3 zones. Green = zone_correct. Red = wrong zone. |
| Kick counters | Count per type (Dollyo, Ap, Yeop, Dwi) |
| Elapsed timer | MM:SS |
| Contact quality % | Color-coded green/yellow/red |
| Fatigue warning | Yellow banner when index < 85% |

**Code:** `src/pages/Train.jsx` · `src/components/ForceGauge.jsx` · `src/components/FootMap.jsx`

---

## 9. Feature 7 — Session History & Charts

- **Sessions tab:** Timeline of completed sessions with kick count, accuracy, force, duration, ACWR badge
- **Trends tab (Chart.js):**
  1. Avg force over last 10 sessions (line, blue)
  2. Contact accuracy over time (line, green)
  3. ACWR bar chart with colored bars per risk zone

**Code:** `src/pages/History.jsx` · `src/db/index.js` → `getSessions()`, `getTrendData()`

---

## 10. Feature 8 — Agentic RAG Coaching (Core AI)

### What "Agentic RAG" means (simply)

| Type | How it works |
|------|-------------|
| Regular chatbot | You ask → AI guesses from training data → can hallucinate |
| RAG | You ask → system retrieves documents → AI answers from documents → grounded |
| **Agentic RAG (Kixora)** | Session ends → system *proactively* retrieves relevant biomechanics + your data → generates personalized coaching without being asked |

> **Source:** Lewis et al. 2020. "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks." *EMNLP 2020.*

---

### 10.1 The Knowledge Base (What Gets Retrieved)

5 hand-validated knowledge chunks in `src/services/gemini.js`. This is our "document store."

| Chunk | Content | Primary Source |
|-------|---------|---------------|
| `dollyo_chagi` | Striking surface = instep. Hip rotation precedes knee extension. Effective mass 20.12%. Error patterns. | Gavagan & Sayers 2017, *PLOS ONE* PMC5571909 |
| `ap_chagi` | Striking surface = ball of foot. Proximal-to-distal energy transfer. Toes-back. | *Front Physiol.* 2025, DOI:10.3389/fphys.2025.1708748 |
| `yeop_chagi` | Striking surface = blade. 90° rotation before extension. Highest force potential (9015 N). | Wasik et al. 2024; Corcoran et al. 2024 |
| `dwi_chagi` | Striking surface = heel. Turning generates power. Chamber leg close to support leg. | Wikipedia TKD; Taekwondo Preschool |
| `general` | Force benchmarks. ACWR thresholds. 4 coaching decision rules. | Corcoran 2024; Gabbett 2016; Gavagan 2017 |

#### The 4 Coaching Rules (in `general` chunk)

| Sensor Pattern | Diagnosis | Coaching Action |
|---------------|-----------|----------------|
| Force ↑ + Accuracy ↓ | Power masking technique error | Rebuild form first, reduce load |
| Accuracy ↑ + Force flat | Technique improving | Add strength/power work |
| Both stagnant 3+ sessions | Plateau | Change drills or deload |
| Force high + wrong zone | Power not channeled correctly | Fix striking surface drills |

---

### 10.2 How Retrieval Works

```
Input:  kick types done in this session ["dollyo_chagi", "ap_chagi"]

Step 1: Always include "general" chunk (benchmarks + rules)
Step 2: For each kick type in session → add its chunk
Step 3: Join with "---" separator
Step 4: Inject into prompt as BIOMECHANICS KNOWLEDGE section

Result: focused, session-relevant knowledge only
```

Why selective? If athlete only did roundhouse kicks, they don't need dwi chagi knowledge. Keeps prompt short and AI focused.

**Code:** `src/services/gemini.js` → `buildKnowledge(kickTypes)`

---

### 10.3 Function 1 — Auto Session Note

**When:** Automatically on "End Session." No user action needed.

**Input data injected into prompt:**
```
SESSION DATA:
Total kicks: 24
Duration: 12 min
Contact accuracy: 71%
Avg force: 1180N
ACWR: 1.2

KICK BREAKDOWN:
Dollyo Chagi: 16 kicks, 58% accuracy, avg force 1050N
Ap Chagi: 8 kicks, 100% accuracy, avg force 820N

BIOMECHANICS KNOWLEDGE:
[dollyo + ap + general chunks]
```

**Prompt constraints (what we tell the AI):**
```
1. Maximum 4 bullet points. Each bullet: 1 sentence max.
2. Start with the biggest issue OR biggest win.
3. Be specific — mention kick type and actual problem.
4. End with ONE goal for next session.
5. Write like a coach, not a data report.
6. NO generic phrases like "great job" or "keep it up".

Format:
• [observation]
• [observation]
🎯 Next session: [specific goal]
```

**Code:** `src/services/gemini.js` → `generateSessionNote(sessionData, kicks)`
**Stored:** `src/db/index.js` → `session_notes` table

---

### 10.4 Function 2 — Conversational Chat

**When:** Athlete types a message in Coach AI → Chat tab.

**What the AI knows per request:**
1. Latest session stats (kicks, accuracy, force, ACWR)
2. Biomechanics chunks relevant to session kick types
3. Last 6 conversation turns (memory)

**Prompt structure:**
```
You are Kixora, a taekwondo AI coach. [system rules]

Current session: {stats}

BIOMECHANICS KNOWLEDGE:
{selected chunks}

RECENT CONVERSATION:
Athlete: [turn -3]
Coach: [turn -2]
Athlete: [turn -1]
Coach: [turn 0]

Athlete: {current message}
Coach:
```

**Code:** `src/services/gemini.js` → `chatWithCoach(userMessage, sessionData, recentHistory, kicks)`

---

### 10.5 Conversation Memory

Every message is saved to IndexedDB on-device (private, no cloud).

```
conversation table fields:
  id, session_id, role (user|assistant), content, timestamp
```

Before each response, last 6 turns are loaded and injected into the prompt. This is what makes it feel like a coach who remembers you.

**Code:** `src/db/index.js` → `addConversationTurn()`, `getRecentConversation(limit=6)`

---

### 10.6 Model Fallback Chain

```
1st: gemini-2.5-flash       ← primary free model (2026)
2nd: gemini-2.5-flash-lite  ← if quota hit
3rd: gemini-2.0-flash       ← last resort
```

On 404 (deprecated) or 429 (quota), silently tries next. Logs used model to browser console.

---

## 11. Database Schema

All data on phone only. No server. No cloud.

| Table | Key Fields | Purpose |
|-------|-----------|---------|
| `sessions` | id, date, status, total_kicks, avg_force_n, contact_accuracy_pct, acwr, kick_breakdown | One row per training session |
| `kicks` | id, session_id, kick_type, peak_force_n, duration_ms, impulse_ns, raw_piezos, zones, classification_confidence, zone_correct | One row per kick |
| `profile` | id, name, age, weight_kg, training_months | Athlete info (single record) |
| `conversation` | id, session_id, role, content, timestamp | Chat history |
| `session_notes` | id, session_id, note, timestamp | Auto-generated AI notes |

**Code:** `src/db/index.js`

---

## 12. Tech Stack

| Layer | Tech | Why |
|-------|------|-----|
| UI | React + Vite (PWA) | Fast, installable on phone |
| Styling | Vanilla CSS | Full control, dark athletic design |
| Database | Dexie.js (IndexedDB) | No server needed, offline-first |
| Charts | Chart.js | Lightweight, mobile-optimized |
| Hardware | Web Bluetooth API | Browser-native BLE connection |
| AI | Google Gemini 2.5 Flash | Free tier, large context, fast |
| HTTPS (dev) | @vitejs/plugin-basic-ssl | Required for BLE on Android Chrome |

**Phone address:** `https://192.168.1.6:5173` (PC and phone must be on same WiFi)
**Phone setup:** Accept the "not secure" warning once → Advanced → Proceed → then works.

---

## 13. Testing & Evaluation Guide

### Functional Tests

| Test | How | Pass condition |
|------|-----|---------------|
| Mock session flow | Tap "Test with Mock Data" → wait 30s → End Session | Coaching note appears in Coach tab |
| AI specificity | Run session with low dollyo accuracy | Note mentions Dollyo and hip rotation |
| Fatigue warning | Let mock session run 10+ kicks | Yellow warning appears |
| ACWR badge | Check History after 2+ sessions | Color-coded ACWR shown on cards |
| Conversation memory | 3-turn chat → ask "what kick were we discussing?" | AI references correct kick type |
| BLE connection | Connect real sock | App shows "LIVE" badge, kicks populate |

### AI Quality Evaluation (rate 1–5)

| Criterion | Bad (1) | Good (5) |
|-----------|---------|---------|
| **Specificity** | "Work on your technique" | "Your Dollyo accuracy (58%) suggests early knee extension before hip rotation" |
| **Groundedness** | Generic fitness advice | References instep contact, hip rotation from literature |
| **Conciseness** | Wall of text | 3-4 bullet points, athlete can read in 20 seconds |

### Hardware Classification Accuracy Test

1. Athlete performs 10 clean Dollyo Chagi kicks
2. Count how many the app correctly classified as Dollyo
3. `accuracy = correct / 10`
4. Repeat for each kick type
5. Expected: high for Dollyo (instep clear), Dwi (heel clear). Yeop may vary.

---

## 14. All Citations

| Paper | Citation | Used For |
|-------|---------|---------|
| Lewis et al. 2020 | Lewis P et al. *EMNLP 2020.* | RAG architecture |
| Gavagan & Sayers 2017 | *PLOS ONE.* PMC5571909. | Dollyo technique, force benchmarks |
| Wasik et al. 2024 | *Appl Sci.* 2024;14:2339. | Effective mass, Yeop force |
| Corcoran et al. 2024 | *Sports (Basel).* 2024;12(3):74. PMC10974023. | Force range 122–9015 N, sensor gap |
| Gabbett 2016 | *Br J Sports Med.* 2016;50(5):273–280. | ACWR thresholds |
| Moreira et al. 2022 | *J Strength Cond Res.* 2022. | Fatigue index, accuracy-first drop |
| Front Physiol. 2025 | DOI:10.3389/fphys.2025.1708748 | Ap chagi energy transfer, Yeop sequencing |

---

## 15. Paper-Worthy Novelty (Copy this into your paper)

> *"Kixora provides an accessible, low-cost alternative to laboratory biomechanical analysis by embedding clinical-grade metrics — contact zone classification, ACWR load management, and fatigue monitoring — into a consumer wearable sock paired with an on-device agentic AI coach grounded in peer-reviewed sports science literature (Lewis et al. 2020; Gavagan & Sayers 2017; Gabbett 2016). No prior work has implemented a RAG-based coaching agent for kick-sport training with live sensor grounding."*

**Three specific novelties:**
1. **Three-zone piezoelectric contact classification** — ball+instep+heel sensor array for real-time TKD contact-zone verification; not done outside a lab (Corcoran et al. 2024 identifies this gap)
2. **App-side rule-based classification** — transparent, explainable, grounded in striking surface literature; more trustworthy than a black-box model
3. **ACWR applied to TKD** — Gabbett's injury prevention framework applied to kick-sport sensor data; first implementation in TKD-specific wearable literature

---

*Document last updated: May 2026 · Kixora v1.0*
