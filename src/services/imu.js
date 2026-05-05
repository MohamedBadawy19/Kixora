// ─────────────────────────────────────────────────────────────────────────────
// IMU Motion Classifier — Kixora
//
// Uses DeviceMotionEvent (phone accelerometer + gyroscope) to continuously
// predict if the athlete is doing:
//   Footwork (0) — walking / stepping around  ← we IGNORE BLE packets when this
//   Kick     (1) — actual kicking motion       ← we PROCESS BLE packets
//   Punch    (2) — stationary punching         ← we IGNORE BLE packets
//
// Pipeline (mirrors the Python notebook exactly):
//   1. Collect rolling window of WINDOW_SIZE samples from DeviceMotionEvent
//   2. Extract 74 features (same formula as extract_features() in notebook)
//   3. Scale with StandardScaler params from imu_scaler.json
//   4. Run XGBoost ONNX model via onnxruntime-web
//   5. Expose getMotionClass() and isKickMotion() for bluetooth.js to call
//
// Sensor units:
//   accelerationIncludingGravity → m/s²  (includes gravity, matches training data)
//   rotationRate                 → deg/s → converted to rad/s (× π/180)
// ─────────────────────────────────────────────────────────────────────────────

const WINDOW_SIZE   = 80;   // same as notebook window_size=80
const FOOTWORK_IDX  = 0;    // Footwork class index from label encoder
const KICK_IDX      = 1;    // Kick class index
const PUNCH_IDX     = 2;    // Punch class index

const DEG_TO_RAD = Math.PI / 180;

// ── State ─────────────────────────────────────────────────────────────────────
let imuBuffer    = [];       // rolling window: [[ax,ay,az,gx,gy,gz], ...]
let lastClass    = null;     // null = model not ready yet
let scalerParams = null;     // loaded from public/imu_scaler.json
let onnxSession  = null;     // onnxruntime-web InferenceSession
let collecting   = false;
let modelReady   = false;
let mockCycleTimer = null;   // for mock IMU mode
let blockedKicks   = 0;      // count of BLE packets dropped due to Footwork

// ── Statistics helpers ────────────────────────────────────────────────────────
function _mean(arr)    { return arr.reduce((s, v) => s + v, 0) / arr.length; }
function _min(arr)     { return Math.min(...arr); }
function _max(arr)     { return Math.max(...arr); }
function _energy(arr)  { return arr.reduce((s, v) => s + v * v, 0) / arr.length; }

function _std(arr) {
  const m = _mean(arr);
  return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / arr.length);
}

function _kurtosis(arr) {
  const m = _mean(arr);
  const s = _std(arr);
  if (s === 0) return 0;
  const n = arr.length;
  return arr.reduce((sum, v) => sum + ((v - m) / s) ** 4, 0) / n - 3;
}

function _skewness(arr) {
  const m = _mean(arr);
  const s = _std(arr);
  if (s === 0) return 0;
  const n = arr.length;
  return arr.reduce((sum, v) => sum + ((v - m) / s) ** 3, 0) / n;
}

// Discrete Fourier Transform magnitudes (rfft equivalent)
// Returns magnitudes for k = 0..floor(n/2) (real FFT output)
function _rfftMagnitudes(data) {
  const n = data.length;
  const halfN = Math.floor(n / 2) + 1;
  const mags = new Float32Array(halfN);
  for (let k = 0; k < halfN; k++) {
    let re = 0, im = 0;
    for (let t = 0; t < n; t++) {
      const angle = (2 * Math.PI * k * t) / n;
      re += data[t] * Math.cos(angle);
      im -= data[t] * Math.sin(angle);
    }
    mags[k] = Math.sqrt(re * re + im * im);
  }
  return mags;
}

// Top-k indices by value (descending)
function _topKValues(arr, k) {
  return [...arr]
    .map((v, i) => ({ v, i }))
    .sort((a, b) => b.v - a.v)
    .slice(0, k)
    .map(x => x.v);
}

// ── Feature extraction (74 features, mirrors Python notebook) ─────────────────
// window: Array<[accX, accY, accZ, gyroX, gyroY, gyroZ]> length=80
function extractFeatures(window) {
  const features = [];
  const nAxes = 6;

  // ── Per-axis statistics (6 axes × 8 stats = 48 features) ─────────────────
  for (let axis = 0; axis < nAxes; axis++) {
    const col = window.map(row => row[axis]);
    const mn  = _mean(col);
    const sd  = _std(col);
    const mi  = _min(col);
    const mx  = _max(col);
    features.push(
      mn,
      sd,
      mi,
      mx,
      mx - mi,           // range
      _energy(col),      // sum(x²)/n
      _kurtosis(col),
      _skewness(col),
    );
  }

  // ── Magnitude signals (2 magnitudes × 4 stats = 8 features) ──────────────
  const accMag  = window.map(r => Math.sqrt(r[0]**2 + r[1]**2 + r[2]**2));
  const gyroMag = window.map(r => Math.sqrt(r[3]**2 + r[4]**2 + r[5]**2));
  for (const mag of [accMag, gyroMag]) {
    features.push(_mean(mag), _std(mag), _min(mag), _max(mag));
  }

  // ── FFT dominant frequencies (6 axes × 3 top freqs = 18 features) ────────
  for (let axis = 0; axis < nAxes; axis++) {
    const col  = window.map(row => row[axis]);
    const mags = _rfftMagnitudes(col);
    const withoutDC = Array.from(mags).slice(1); // skip DC (index 0)
    const top3 = _topKValues(withoutDC, 3);
    features.push(...top3);
  }

  // Total: 48 + 8 + 18 = 74 ✅
  return features;
}

// ── Scale features using StandardScaler params ────────────────────────────────
function scaleFeatures(features) {
  const { mean_, scale_ } = scalerParams;
  return features.map((v, i) => (v - mean_[i]) / scale_[i]);
}

// ── Rule-based IMU classifier (physics, no ML needed) ────────────────────────
//
// Phone placement: WAIST (belt/shorts waistband)
//
// Biomechanical basis:
//   KICK  — Hip rotation is the primary power source in TKD kicks.
//            At waist level the gyroscope captures this as a SHARP HIGH spike.
//            Literature: 300-500 deg/s at impact (Gavagan & Sayers 2017).
//            Threshold set at 2.5 rad/s (≈143 deg/s) for early detection.
//
//   FOOTWORK — Stepping/shuffling: low gyro + rhythmic accel variance.
//              Peak gyro stays well below the kick threshold.
//
//   PUNCH — Arm/shoulder with minimal hip rotation. Gyro intermediate.
//
// Thresholds — adjust here if too sensitive / not sensitive enough:
const RULE = {
  // ── Kick detection ──────────────────────────────────────────────────────────
  // Conservative — hand/wrist movements can reach 2-3 rad/s easily.
  // These only matter when ONNX fails; ONNX is the primary classifier.
  KICK_GYRO_MIN:      4.5,   // rad/s  — hip rotation (was 2.5, too sensitive)
  KICK_ACCEL_MIN:     5.0,   // m/s²   — dynamic waist displacement (was 3.0)
  KICK_GYRO_ONLY:     6.0,   // rad/s  — gyro alone sufficient (was 3.5)

  // ── Static / standing-still ─────────────────────────────────────────────────
  STATIC_GYRO_MAX:    0.30,  // rad/s  — phone held still
  STATIC_ACC_STD_MAX: 0.20,  // m/s²   — phone held still

  // ── Footwork ────────────────────────────────────────────────────────────────
  FOOTWORK_GYRO_MAX:  1.00,  // rad/s  — below this = not a kick/punch
  FOOTWORK_ACCEL_STD: 0.50,  // m/s²   — minimum rhythmic stepping vibration
};

function ruleBasedClassify(window) {
  // Gyroscope magnitude per sample
  const gyroMag    = window.map(r => Math.sqrt(r[3]**2 + r[4]**2 + r[5]**2));
  const gyroPeak   = Math.max(...gyroMag);

  // Total acceleration magnitude per sample
  const accMag     = window.map(r => Math.sqrt(r[0]**2 + r[1]**2 + r[2]**2));
  const accStd     = _std(accMag);

  // Dynamic accel = deviation of magnitude from gravity (9.8 m/s²)
  const dynamicPeak = Math.max(...accMag.map(m => Math.abs(m - 9.8)));

  // ── 0. STATIC: holding still — phone barely moving ────────────────────────
  // BUG FIXED: previously gyro≈0 fell into the Footwork branch.
  // Standing still or holding phone in hand → gyro ≈ 0, accStd ≈ 0.
  // This is NOT footwork (which requires rhythmic stepping motion).
  // Classify as Punch (stationary, foot planted) so we don't block kicks.
  if (gyroPeak < RULE.STATIC_GYRO_MAX && accStd < RULE.STATIC_ACC_STD_MAX) {
    return { cls: PUNCH_IDX, confidence: 0.75,
      reason: `static — gyro:${gyroPeak.toFixed(2)}, accStd:${accStd.toFixed(2)} (both near zero)` };
  }

  // ── 1. KICK: high gyro spike + dynamic acceleration burst ─────────────────
  if (gyroPeak >= RULE.KICK_GYRO_MIN && dynamicPeak >= RULE.KICK_ACCEL_MIN) {
    const confidence = Math.min(1.0,
      (gyroPeak    / RULE.KICK_GYRO_MIN)  * 0.6 +
      (dynamicPeak / RULE.KICK_ACCEL_MIN) * 0.4
    );
    return { cls: KICK_IDX, confidence,
      reason: `gyro:${gyroPeak.toFixed(2)} rad/s + dynA:${dynamicPeak.toFixed(2)} m/s²` };
  }

  // ── 2. KICK (gyro-only): very strong hip rotation, no big accel needed ────
  if (gyroPeak >= RULE.KICK_GYRO_ONLY) {
    return { cls: KICK_IDX,
      confidence: Math.min(1.0, gyroPeak / RULE.KICK_GYRO_ONLY),
      reason: `strong gyro-only: ${gyroPeak.toFixed(2)} rad/s` };
  }

  // ── 3. FOOTWORK: low gyro AND rhythmic stepping motion ────────────────────
  // BOTH conditions required — low gyro alone is NOT enough.
  // Footwork creates rhythmic body oscillation → accStd must be elevated.
  if (gyroPeak < RULE.FOOTWORK_GYRO_MAX && accStd >= RULE.FOOTWORK_ACCEL_STD) {
    return { cls: FOOTWORK_IDX, confidence: 0.82,
      reason: `gyro:${gyroPeak.toFixed(2)} (low) + accStd:${accStd.toFixed(2)} (rhythmic)` };
  }

  // ── 4. LOW MOTION AMBIGUOUS: low gyro but insufficient stepping signal ────
  // e.g. swaying slightly, shifting weight, slow upper-body movement.
  // Not clearly footwork, not clearly punch. Fail-open → Punch
  // (Don't block kicks just because classifier is uncertain)
  if (gyroPeak < RULE.FOOTWORK_GYRO_MAX) {
    return { cls: PUNCH_IDX, confidence: 0.45,
      reason: `low gyro:${gyroPeak.toFixed(2)}, insufficient accStd:${accStd.toFixed(2)}` };
  }

  // ── 5. PUNCH: intermediate gyro (torso rotation, no full hip rotation) ────
  return { cls: PUNCH_IDX, confidence: 0.60,
    reason: `moderate gyro:${gyroPeak.toFixed(2)} rad/s` };
}

// ── Combined inference: ONNX primary, rule-based fallback ────────────────────
//
// ONNX model is trained on real IMU data → it is the primary classifier.
// Rule-based is only used when ONNX fails to load or throws a runtime error.
//
// Previous "either says kick → use kick" fusion was causing the rule-based
// classifier (too sensitive to hand movement) to override the ONNX model.
async function runInference(window) {
  // ── Try ONNX first (primary) ──────────────────────────────────────────────
  if (onnxSession && scalerParams?.mean_) {
    try {
      const features  = extractFeatures(window);
      const scaled    = scaleFeatures(features);
      const { Tensor } = await import('onnxruntime-web');
      const tensor    = new Tensor('float32', Float32Array.from(scaled), [1, scaled.length]);
      const results   = await onnxSession.run({ float_input: tensor });
      const labelData = results.label?.data ?? results[Object.keys(results)[0]].data;
      lastClass = Number(labelData[0]);
      console.debug(`[IMU ONNX] → ${['Footwork','Kick','Punch'][lastClass]}`);
      return; // ONNX succeeded — stop here, ignore rule-based
    } catch (err) {
      console.warn('[IMU] ONNX inference error, falling back to rule-based:', err.message);
    }
  }

  // ── Fallback: rule-based only (when ONNX not loaded or errored) ───────────
  const rule = ruleBasedClassify(window);
  lastClass  = rule.cls;
  console.debug(`[IMU Rule fallback] ${['Footwork','Kick','Punch'][rule.cls]} — ${rule.reason}`);
}

// ── DeviceMotionEvent handler ─────────────────────────────────────────────────
function onMotion(e) {
  const acc  = e.accelerationIncludingGravity;
  const gyro = e.rotationRate;
  if (!acc || !gyro) return;

  const sample = [
    acc.x  ?? 0,
    acc.y  ?? 0,
    acc.z  ?? 0,
    (gyro.alpha ?? 0) * DEG_TO_RAD,   // deg/s → rad/s
    (gyro.beta  ?? 0) * DEG_TO_RAD,
    (gyro.gamma ?? 0) * DEG_TO_RAD,
  ];

  imuBuffer.push(sample);
  if (imuBuffer.length > WINDOW_SIZE) imuBuffer.shift();

  // Run combined inference whenever we have a full window
  if (imuBuffer.length === WINDOW_SIZE && modelReady) {
    runInference(imuBuffer); // pass raw window (rule + ONNX both receive it)
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Load the ONNX model and scaler params.
 * Call this once at app startup (e.g. in App.jsx useEffect).
 * Fails gracefully — if model can't load, kicks are never blocked.
 */
export async function initIMU() {
  // ── Step 1: Try to load scaler params (only needed for ONNX) ─────────────
  try {
    const res = await fetch('/imu_scaler.json');
    if (res.ok) {
      scalerParams = await res.json();
      console.log('[IMU] Scaler loaded. Classes:', scalerParams.classes);
    }
  } catch (_) { /* scaler is optional — rule-based works without it */ }

  // ── Step 2: Try to load ONNX model (optional enhancement) ────────────────
  try {
    const { InferenceSession } = await import('onnxruntime-web');
    onnxSession = await InferenceSession.create('/imu_model.onnx');
    console.log('[IMU] ONNX model loaded — running rule + ML fusion.');
  } catch (err) {
    console.info('[IMU] ONNX model not loaded (rule-based classifier will run standalone):', err.message);
    onnxSession = null;
  }

  // ── Step 3: Rule-based classifier always works — activate ────────────────
  // Even without ONNX, the physics-based classifier (gyro + accel thresholds)
  // will correctly distinguish kicks from footwork/punch.
  modelReady = true;
  console.log('[IMU] Rule-based classifier active' + (onnxSession ? ' + ONNX fusion' : ' (standalone)'));
  return true;  // always succeeds — rule-based needs no external files
}

/**
 * Start collecting IMU data from the phone's sensors.
 * On iOS 13+ this must be called from a user gesture (e.g. button click).
 * Returns true if permission was granted, false otherwise.
 */
export async function startIMUCollection() {
  if (collecting) return true;

  // iOS 13+ requires explicit permission
  if (typeof DeviceMotionEvent !== 'undefined' &&
      typeof DeviceMotionEvent.requestPermission === 'function') {
    try {
      const perm = await DeviceMotionEvent.requestPermission();
      if (perm !== 'granted') {
        console.warn('[IMU] Motion permission denied');
        return false;
      }
    } catch (err) {
      console.warn('[IMU] Permission request error:', err.message);
      return false;
    }
  }

  window.addEventListener('devicemotion', onMotion);
  collecting = true;
  console.log('[IMU] Collection started');
  return true;
}

export function stopIMUCollection() {
  window.removeEventListener('devicemotion', onMotion);
  collecting = false;
  imuBuffer = [];
  lastClass = null;
}

/**
 * Returns 'Footwork', 'Kick', 'Punch', or null (not ready).
 */
export function getMotionClass() {
  if (lastClass === null || !scalerParams) return null;
  return scalerParams.classes[lastClass] ?? null;
}

/**
 * True if the model is confident the current motion is a real kick.
 * When the model is not ready → returns true (fail-open: don't block kicks).
 */
export function isKickMotion() {
  if (!modelReady || lastClass === null) return true; // fail-open
  return lastClass === KICK_IDX;
}

/**
 * True if the current motion is Footwork (stepping around, not kicking).
 * Also increments the internal blocked-kick counter each time it returns true.
 * Used to filter false positives from the foot sensor.
 */
export function isFootwork() {
  if (!modelReady || lastClass === null) return false; // fail-open
  if (lastClass === FOOTWORK_IDX) {
    blockedKicks++;
    return true;
  }
  return false;
}

/** Returns how many kicks have been blocked since last reset. */
export function getBlockedCount() { return blockedKicks; }

/** Call at session start to reset the counter. */
export function resetBlockedCount() { blockedKicks = 0; }

/**
 * True if the current motion is Punch (stationary, arm strike).
 * Foot is planted — any sensor trigger is a false positive.
 * Also increments the blocked counter.
 */
export function isPunch() {
  if (!modelReady || lastClass === null) return false; // fail-open
  if (lastClass === PUNCH_IDX) {
    blockedKicks++;
    return true;
  }
  return false;
}

// ── MOCK IMU (for desktop testing without real phone sensors) ─────────────────

const MOCK_CLASSES = ['Footwork', 'Kick', 'Punch'];

/**
 * Starts a mock IMU that automatically cycles through motion classes.
 * Pattern: 5s Kick → 3s Footwork → repeat
 * Use this in mock/test mode so the IMU filter can be demonstrated in browser.
 */
export function startMockIMU() {
  // Ensure scalerParams.classes exists for getMotionClass()
  if (!scalerParams) {
    scalerParams = { classes: MOCK_CLASSES };
  }
  modelReady = true;
  lastClass  = KICK_IDX; // start as Kick so first kicks go through

  console.log('[IMU Mock] Started — cycling Kick (5s) → Footwork (3s)');

  // Cycle: Kick (5s) → Footwork (3s) → Punch (4s) → repeat
  const SEQUENCE = [
    { cls: KICK_IDX,     ms: 5000 },  // 5s: kicks go through
    { cls: FOOTWORK_IDX, ms: 3000 },  // 3s: kicks blocked (footwork stepping)
    { cls: PUNCH_IDX,    ms: 4000 },  // 4s: kicks blocked (punch, foot planted)
  ];
  let seqIdx = 0;

  function scheduleNext() {
    const { cls, ms } = SEQUENCE[seqIdx % SEQUENCE.length];
    lastClass = cls;
    console.log(`[IMU Mock] → ${MOCK_CLASSES[cls]} for ${ms / 1000}s`);
    mockCycleTimer = setTimeout(() => {
      seqIdx++;
      scheduleNext();
    }, ms);
  }

  scheduleNext();
}

/**
 * Stop mock IMU cycle.
 */
export function stopMockIMU() {
  clearTimeout(mockCycleTimer);
  mockCycleTimer = null;
  lastClass  = null;
  modelReady = false;
  console.log('[IMU Mock] Stopped');
}

/**
 * Manually override the IMU class (for debugging/demo).
 * @param {'Footwork'|'Kick'|'Punch'} className
 */
export function setMockClass(className) {
  if (!scalerParams) scalerParams = { classes: MOCK_CLASSES };
  modelReady = true;
  lastClass  = MOCK_CLASSES.indexOf(className);
  console.log(`[IMU Mock] Forced → ${className}`);
}
