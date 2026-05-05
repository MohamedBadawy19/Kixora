# KIXORA — Complete Project Reference
### AI Taekwondo Training Assistant · Assistive Technology Project

---

## 1. What is Kixora?

Kixora is a **Progressive Web App (PWA)** that connects via Web Bluetooth to a smart training sock worn during taekwondo practice. The sock's sensors measure every kick in real-time. The app classifies kick type, measures contact quality, tracks training load across weeks, and generates AI coaching notes automatically after every session.

**Assistive Technology Angle:** Most athletes cannot access a biomechanics lab or coach with sensor equipment. Kixora delivers clinical-grade kick analysis to any athlete with an Android phone — democratizing sports science.

---

## 2. System Architecture Overview

```
[ESP32-S3 Smart Sock]
   FSR (dorsal) + 3 Piezos (ball/instep/heel)
        │  BLE JSON packet every kick event
        ▼
[Phone Browser — Web Bluetooth]
        │
   ┌────┴─────────────────────────────────────┐
   │  IMU Gate (imu.js)                        │
   │  DeviceMotionEvent → 74 features          │
   │  XGBoost ONNX model → Footwork/Kick/Punch │
   │  Rule-based fallback (physics thresholds) │
   └────┬─────────────────────────────────────┘
        │ Only passes if classified as KICK
        ▼
   [bluetooth.js] → classifyKick() → piezo dominance
        │
        ▼
   [IndexedDB / Dexie] ← stores every kick + session
        │
        ▼
   [Gemini 2.5 Flash API] ← post-session RAG coaching
```

---

## 3. Hardware Layer

### Sensor Positions

| Sensor | Location | Measures |
|--------|----------|----------|
| FSR (Force Sensing Resistor) | **Dorsal (top)** of foot, mid-foot | Impact force (N) when instep contacts target |
| Piezo B | Plantar — ball of foot (front sole) | Vibration amplitude when ball contacts target |
| Piezo I | Plantar — instep (mid sole) | Vibration amplitude when instep contacts target |
| Piezo H | Plantar — heel (rear sole) | Vibration amplitude when heel contacts target |
| ESP32-S3 | Sock casing | BLE transmission, ADC reading, state machine |

> **Why FSR on dorsal (top)?** The instep/dorsal surface contacts the target during a roundhouse kick. The FSR captures the compression from the impact. The piezos on the sole capture vibration from each contact zone regardless of orientation.

### BLE Packet Format

```json
{"f": 1420, "d": 84, "b": 45, "i": 890, "h": 12}
```

| Field | Meaning | Unit |
|-------|---------|------|
| `f` | FSR peak value | Raw ADC 0–4095 |
| `d` | Kick event duration | ms |
| `b` | Ball piezo peak | Raw ADC 0–4095 |
| `i` | Instep piezo peak | Raw ADC 0–4095 |
| `h` | Heel piezo peak | Raw ADC 0–4095 |

### ESP32 Firmware — State Machine (esp32_firmware.ino)

The firmware uses a **non-blocking state machine** with no `delay()` calls — critical for BLE stack health.

```
IDLE → any sensor > THRESHOLD (700 ADC) AND debounce (500ms) passed
     → enter COLLECTING, seed peak values

COLLECTING → update peaks every loop iteration (~10,000/s)
           → after PEAK_WINDOW (80ms) → sendPacket() → back to IDLE
```

**Why 80ms window?** A taekwondo kick contact lasts 20–80ms (Gavagan & Sayers 2017). 80ms captures the full impulse peak without merging adjacent kicks.

---

## 4. Dual-Layer Classification System (The Core Innovation)

Kixora uses **two independent classifiers** working at two different levels:

| Layer | Input | Output | Purpose |
|-------|-------|--------|---------|
| **IMU Classifier** (imu.js) | Phone accelerometer + gyroscope | Footwork / Kick / Punch | Gate — blocks false positives from non-kick motions |
| **Piezo Classifier** (metrics.js) | Raw piezo ADC values from sock | dollyo / ap / yeop / dwi chagi | Determines which kick type was performed |

### Why Two Layers?

Without the IMU gate, the sock would register foot contacts from walking, stumbling, or adjusting stance as kicks. The IMU on the phone detects the characteristic **hip rotation** of a real kick and blocks any BLE packet that arrives during footwork or stationary movement.

---

## 5. Layer 1 — IMU Motion Classifier (imu.js)

### Phone Placement
**Waist level** (belt/shorts waistband). Hip rotation is the primary power source in TKD kicks (Gavagan & Sayers 2017), producing a sharp gyroscope spike detectable at waist level.

### Feature Extraction — 74 Features

From each 80-sample window (DeviceMotionEvent at ~50Hz = 1.6s window):

| Group | Features | Count |
|-------|----------|-------|
| Per-axis stats (mean, std, min, max, range, energy, kurtosis, skewness) | 6 axes × 8 stats | **48** |
| Magnitude signals (acc magnitude, gyro magnitude) | 2 × 4 stats | **8** |
| FFT dominant frequencies (top-3 magnitudes, DC removed) | 6 axes × 3 | **18** |
| **Total** | | **74** |

These 74 features **exactly mirror** the Python training notebook (`extract_features()` function).

### ONNX Model

- Algorithm: **XGBoost** (trained in Python, exported to ONNX via onnxmltools)
- Input: `[1, 74]` float32 tensor, StandardScaler normalized
- Output: class index — 0=Footwork, 1=Kick, 2=Punch
- Runtime: `onnxruntime-web` — **runs entirely in the browser, no server**
- Model file: `public/imu_model.onnx` (241 KB)
- Scaler file: `public/imu_scaler.json` (mean_ and scale_ arrays)

### Rule-Based Fallback (Physics-Based)

When ONNX fails to load (network error, browser incompatibility), a physics classifier runs:

| Condition | Classification |
|-----------|---------------|
| gyro_peak ≥ 4.5 rad/s AND dynamic_accel ≥ 5.0 m/s² | Kick |
| gyro_peak ≥ 6.0 rad/s (gyro alone sufficient) | Kick |
| gyro_peak < 0.30 AND accStd < 0.20 | Static/Punch (not footwork) |
| gyro_peak < 1.0 AND accStd ≥ 0.50 | Footwork |
| otherwise | Punch |

> **Biomechanical basis:** Hip rotation during TKD kicks reaches 300–500 deg/s (≈5.2–8.7 rad/s) at impact (Gavagan & Sayers 2017). Thresholds set conservatively at 4.5 rad/s to avoid blocking real kicks.

### ONNX-First Architecture

```
runInference(window):
  if onnxSession loaded:
    → extract 74 features → StandardScale → ONNX inference → lastClass
    → RETURN (rule-based ignored)
  else (ONNX failed):
    → ruleBasedClassify(window) → lastClass
```

The previous "either says kick → use kick" fusion was causing false positives. ONNX is now the sole authority when available.

### Cross-Check in bluetooth.js (Footwork Edge Case)

Even when IMU says Footwork, a packet is allowed through if:
- **Heel is NOT active** (h < 150) — real walking always fires heel
- **Ball or instep IS active** (> 200) — indicates kick not step

This prevents blocking a kick that happens to coincide with a footwork IMU window.

### Fail-Open Design

If the model is not ready or lastClass is null, `isKickMotion()` returns `true` — kicks are **never blocked** due to model failure.

---

## 6. Layer 2 — Piezo Kick Classifier (metrics.js)

### Logic

```
total = b + i + h
dominanceRatio = max(b, i, h) / total
confidence = dominanceRatio × 100

if dominanceRatio < 0.55  → yeop_chagi (blade — signal distributed)
elif i >= b and i >= h    → dollyo_chagi (instep dominant)
elif b > i and b >= h     → ap_chagi (ball dominant)
else                      → dwi_chagi (heel dominant)
```

### Literature Basis

| Kick | Striking Surface | Source |
|------|-----------------|--------|
| Dollyo Chagi (Roundhouse) | Instep | Gavagan & Sayers 2017; Bercades et al. 2023 |
| Ap Chagi (Front Kick) | Ball of foot | Front. Physiol. 2025 DOI:10.3389/fphys.2025.1708748 |
| Yeop Chagi (Side Kick) | Blade (outer edge) | Wasik et al. 2024, Appl Sci 14:2339 |
| Dwi Chagi (Back Kick) | Heel | Taekwondo Preschool; Wikipedia TKD |

### zone_correct

```
zone_correct = true  if confidence > 60%  (one zone clearly led)
zone_correct = false if confidence ≤ 60%  (signal spread = imprecise contact)
```

---

## 7. Force Estimation with Sensor Placement Correction (metrics.js)

**Problem:** The FSR is only on the dorsal (top) of the foot. It is only compressed when the *top* of the foot contacts the target (roundhouse kick). For all other kicks, the sole contacts the target and the FSR underestimates force.

**Solution — kick-type-aware estimation:**

| Kick | Force Estimate |
|------|---------------|
| dollyo_chagi | `max(fsr, piezo_instep)` — FSR is accurate |
| ap_chagi | `max(fsr, piezo_ball)` — ball piezo is reliable |
| dwi_chagi | `max(fsr, piezo_heel)` — heel piezo is reliable |
| yeop_chagi | `max(fsr, piezo_ball, piezo_heel)` — blade = between zones |

**Literature benchmarks:**
- Full range across all levels: 122 N – 9,015 N (Corcoran et al. 2024)
- Black belt roundhouse avg: 1,547 ± 530 N (Gavagan & Sayers 2017)
- Side kick max: 9,015 N (Wasik et al. 2024)

**Impulse:** `impulse_Nms = peak_force × duration_ms` — captures push-through quality beyond peak force (Corcoran et al. 2024).

---

## 8. Fatigue Index (metrics.js)

```
Fatigue Index = (avg of last 5 kick forces / session peak force) × 100

< 85% → show warning banner: "Force dropping X% below session peak"
```

Requires ≥ 10 kicks before activating.

> **Source:** "Contact accuracy decreases before peak force — making it an earlier fatigue indicator." — Moreira et al. 2022, J. Strength Cond. Res.

---

## 9. ACWR — Injury Prevention Monitor (db/index.js)

```
Acute  = total kicks in current session
Chronic = avg kicks/session over last 28 completed sessions

ACWR = Acute / Chronic
```

| ACWR | Zone | Color |
|------|------|-------|
| < 0.8 | Underloaded | Blue |
| 0.8 – 1.3 | **Optimal** | Green |
| 1.3 – 1.5 | Caution | Yellow |
| > 1.5 | **High Risk** | Red |

> **Source:** Gabbett TJ. 2016. Br J Sports Med 50(5):273–280.

**Novel application:** Gabbett's ACWR framework was developed for team sports (rugby). Applying it to individual kick-sport sensor data (counting kicks per session as the workload unit) is a **novel translation** not present in prior TKD wearable literature.

---

## 10. Agentic RAG Coaching (gemini.js)

### What "Agentic RAG" Means

| Type | Behavior |
|------|----------|
| Regular chatbot | Answers from training data, can hallucinate |
| RAG (Lewis et al. 2020) | Retrieves documents first, answers from them |
| **Agentic RAG (Kixora)** | *Proactively* triggers on session end, selects relevant biomechanics chunks, generates personalized note without user asking |

### Knowledge Base (5 Chunks)

| Chunk | Key Content | Primary Source |
|-------|------------|----------------|
| `dollyo_chagi` | Instep contact, hip rotation before knee extension, effective mass 20.12%, error patterns | Gavagan & Sayers 2017 PMC5571909 |
| `ap_chagi` | Ball of foot, proximal-to-distal energy transfer, toes pulled back | Front. Physiol. 2025 |
| `yeop_chagi` | 90° rotation before extension, highest force potential 9015N | Wasik et al. 2024; Corcoran et al. 2024 |
| `dwi_chagi` | Heel contact, turning generates power, chamber leg close to support | Taekwondo Preschool |
| `general` | Force benchmarks 122–9015N, ACWR thresholds, 4 coaching decision rules | Corcoran 2024; Gabbett 2016; Gavagan 2017 |

### Retrieval Strategy (buildKnowledge)

```
1. Always include "general" chunk (benchmarks + rules)
2. For each kick type performed this session → add its chunk
3. Kick types NOT done this session → excluded
4. Join chunks with "---" separator
5. Inject as BIOMECHANICS KNOWLEDGE into prompt
```

Why selective? An athlete who only did roundhouse kicks doesn't need dwi chagi knowledge. Focused context = more specific AI output.

### 4 Coaching Decision Rules (in general chunk)

| Sensor Pattern | Diagnosis | Action |
|----------------|-----------|--------|
| Force ↑ + Accuracy ↓ | Power masking technique error | Rebuild form first |
| Accuracy ↑ + Force flat | Technique improving | Add strength work |
| Both stagnant 3+ sessions | Plateau | Change drills or deload |
| Force high + wrong zone | Power not channeled correctly | Fix striking surface drills |

### Function 1: Auto Session Note (generateSessionNote)

Triggered automatically on "End Session." Injects: total kicks, duration, contact accuracy%, avg force, ACWR, per-kick-type breakdown, and retrieved knowledge chunks.

**Output constraints injected in prompt:**
- Max 4 bullet points, 1 sentence each
- Start with biggest issue OR biggest win
- Be specific — name the kick type and the actual data
- End with ONE goal for next session
- Write like a coach, not a report
- No generic phrases ("great job", "keep it up")

### Function 2: Conversational Chat (chatWithCoach)

Real-time Q&A. Each request includes: current session stats, retrieved knowledge chunks for this session's kick types, and last 6 conversation turns for memory.

### Gemini Model Fallback Chain

```
1st try: gemini-2.5-flash       (primary free 2026 model)
2nd try: gemini-2.5-flash-lite  (lighter, on 429 quota error)
3rd try: gemini-2.0-flash       (last resort on 404/quota)
```

Silently falls back on 429 (quota) or 404 (deprecated). API key stored in localStorage only — never committed to repo or sent anywhere except Google's API directly.

---

## 11. Database Schema (Dexie IndexedDB)

All data stored **on-device only**. No server. No cloud. Fully private.

| Table | Key Fields |
|-------|-----------|
| `sessions` | id, date, status, duration_ms, total_kicks, avg_force_n, contact_accuracy_pct, acwr, kick_breakdown |
| `kicks` | id, session_id, timestamp, kick_type, peak_force_n, duration_ms, impulse_ns, raw_piezos, zones, classification_confidence, zone_correct |
| `profile` | id, name, age, weight_kg, training_months |
| `conversation` | id, session_id, role (user/assistant), content, timestamp |
| `session_notes` | id, session_id, note, timestamp |

---

## 12. Live Training HUD (Train.jsx)

| Element | Description |
|---------|-------------|
| Circular ForceGauge | Ring fills 0–3000N. Session peak shown as faint outer ring marker. Flashes on each kick. |
| FootMap SVG | 3-zone foot diagram. Green = correct zone. Red = wrong zone. Updates per kick. |
| IMU Live Badge | Shows current motion class: 🦵 KICK / 🚶 FOOTWORK / 👊 PUNCH in real-time |
| Kick Counters | Per-type counts (Dollyo, Ap, Yeop, Dwi) with color-coded dots |
| Elapsed Timer | MM:SS live counter |
| Contact Quality % | Color-coded: green ≥75%, yellow ≥55%, red <55% |
| Fatigue Warning | Yellow banner when fatigue index < 85% |
| Blocked Count | Shows how many BLE packets were filtered by the IMU gate |
| LIVE / MOCK badge | Indicates BLE hardware mode or mock test mode |

---

## 13. Session History & Trends (History.jsx)

- **Sessions tab:** Timeline cards — date, duration, kick count, accuracy, avg force, ACWR badge
- **Trends tab (Chart.js):**
  - Avg force per session (line, blue)
  - Contact accuracy per session (line, green)
  - ACWR per session (bar, colored by risk zone)

---

## 14. Tech Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| UI Framework | React 19 + Vite | Fast, PWA-capable, mobile-first |
| Styling | Vanilla CSS | Full control, dark athletic design system |
| ML Inference | ONNX Runtime Web | XGBoost runs entirely in browser, no server |
| AI Coaching | Google Gemini 2.5 Flash | Free tier, large context window, fast |
| Hardware Link | Web Bluetooth API | Browser-native BLE, no app install |
| Storage | Dexie.js (IndexedDB) | Offline-first, no backend needed |
| Charts | Chart.js via react-chartjs-2 | Lightweight, mobile-optimized |
| Routing | React Router v7 | 4-tab mobile navigation |
| State | Zustand | Lightweight global state |
| Hosting | Netlify (GitHub auto-deploy) | Free HTTPS — required for Web Bluetooth |
| HTTPS (dev) | @vitejs/plugin-basic-ssl | Self-signed cert for local mobile testing |

---

## 15. Deployment (PWA on Netlify)

- Live URL: `https://kixora-tkd.netlify.app`
- Auto-redeploys on every `git push` to `main`
- HTTPS provided by Netlify — mandatory for Web Bluetooth API on Android Chrome
- `manifest.json` enables "Add to Home Screen" — installs as native-feeling app
- `netlify.toml` sets SPA redirect (`/* → /index.html`) and COOP/COEP headers for ONNX threading

---

## 16. Mock / Demo Mode

For demos without hardware, "Test with Mock Data" mode:
- `startMockIMU()` cycles: Kick (5s) → Footwork (3s) → Punch (4s) — automatically
- `generateMockKick()` produces realistic piezo/FSR values per kick type
- BLE packets are simulated every 2 seconds
- IMU gate still operates — footwork and punch windows block mock kicks
- The blocked count is shown in the HUD — demonstrates the filter working live

---

## 17. Novelty Claims

> *"Kixora provides an accessible, low-cost alternative to laboratory biomechanical analysis by embedding clinical-grade metrics — contact zone classification, ACWR load management, and fatigue monitoring — into a consumer wearable sock paired with an on-device agentic AI coach grounded in peer-reviewed sports science literature. No prior work has implemented a RAG-based coaching agent for kick-sport training with live sensor grounding."*

### Four Specific Novelties

1. **Dual-layer motion classification** — Combines a phone-worn IMU classifier (XGBoost ONNX) with a sock-worn piezo classifier. The IMU layer runs on the athlete's phone using `DeviceMotionEvent`, classifying body motion into Footwork/Kick/Punch before processing any foot sensor data. This two-device sensor fusion for false-positive suppression in TKD wearables is not documented in prior literature.

2. **Three-zone piezoelectric contact classification** — Ball + instep + heel sensor array for real-time contact-zone verification with dominance ratio confidence scoring. Corcoran et al. 2024 identifies the absence of consumer wearables with contact-zone specificity as a gap; Kixora addresses it.

3. **FSR placement-aware force correction** — The FSR on the dorsal surface only measures accurately for roundhouse kicks (instep contacts target = FSR compressed). For other kick types, the dominant piezo ADC value is used as force proxy. This kick-type-aware force estimation is not present in prior wearable literature.

4. **ACWR applied to TKD kick counting** — Gabbett's (2016) injury prevention ratio, developed for team sports, applied to individual kick-sport sensor data using total kicks per session as the workload unit. First implementation of ACWR in TKD-specific wearable technology.

---

## 18. Testing Guide

### Functional Tests

| Test | Steps | Pass Condition |
|------|-------|---------------|
| Mock session end-to-end | Tap "Test with Mock Data" → wait 30s → End Session | AI coaching note appears in Coach tab |
| IMU filter visible | Watch mock session HUD | Blocked count increments during footwork/punch windows |
| AI specificity | Run session with low dollyo accuracy | Note mentions Dollyo Chagi and hip rotation |
| Fatigue warning | Let mock session run 10+ kicks | Yellow fatigue banner appears |
| ACWR badge | Run 2+ sessions → History tab | Color-coded ACWR badge on session cards |
| Conversation memory | 3-turn chat → ask "what kick did we discuss?" | AI references correct kick type |
| BLE connection | Power on sock, tap "Connect Sock" | App shows 📡 LIVE badge |

### AI Quality Rubric (Rate 1–5)

| Criterion | Score 1 | Score 5 |
|-----------|---------|---------|
| **Specificity** | "Work on your technique" | "Your Dollyo accuracy (58%) suggests early knee extension before hip rotation" |
| **Groundedness** | Generic fitness advice | References instep contact and hip rotation from Gavagan & Sayers |
| **Conciseness** | Wall of text | 3–4 bullets, readable in 20 seconds |

---

## 19. All Citations

| Paper | Full Citation | Used For |
|-------|-------------|----------|
| Lewis et al. 2020 | Lewis P, et al. Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks. *EMNLP 2020.* | RAG architecture justification |
| Gavagan & Sayers 2017 | Gavagan CJ, Sayers MGL. *PLOS ONE.* 2017; PMC5571909. | Dollyo technique, force benchmarks, hip rotation timing |
| Wasik et al. 2024 | Wasik J, et al. *Appl Sci.* 2024;14:2339. | Effective mass, Yeop force 9015N, blade striking surface |
| Corcoran et al. 2024 | Corcoran K, et al. *Sports (Basel).* 2024;12(3):74. PMC10974023. | Force range 122–9015N, sensor gap identification, impulse |
| Gabbett 2016 | Gabbett TJ. *Br J Sports Med.* 2016;50(5):273–280. | ACWR thresholds (0.8–1.3 optimal, >1.5 high risk) |
| Moreira et al. 2022 | Moreira L, et al. *J Strength Cond Res.* 2022. | Fatigue index, accuracy drops before force |
| Front. Physiol. 2025 | DOI:10.3389/fphys.2025.1708748 | Ap chagi energy transfer, Yeop rotation sequencing |
| Bercades et al. 2023 | Bercades et al. 2023. | Dollyo striking surface = instep |

---

*Kixora v1.0 · May 2026 · mohamedbadawy19/Kixora*
