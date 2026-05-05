// ─────────────────────────────────────────────────────────
// Mock sensor data — simulates ESP32-S3 raw output
// Sends raw piezo amplitudes (0–4095 ADC range)
// App does classification (not ESP32, no ML needed)
//
// Raw packet shape matches bluetooth.js expectation:
//   { f, d, b, i, h }
//   f = FSR force (N), d = duration (ms)
//   b/i/h = raw piezo ADC (0-4095)
// ─────────────────────────────────────────────────────────

function rand(min, max) {
  return Math.round(min + Math.random() * (max - min));
}

// ── Kick patterns ─────────────────────────────────────────
// Each entry: realistic raw piezo values per kick type
// "clean" = textbook technique, "messy" = imprecise contact
const KICK_PATTERNS = [
  // ── Roundhouse Kick (Dollyo) — instep (TOP of foot) hits target ───────────
  // FSR is on top → gets compressed → f is HIGH and reliable
  { f: [900, 2000], d: [60, 120], b: [20,  80],  i: [700, 1100], h: [10, 60]  }, // clean
  { f: [850, 1600], d: [60, 120], b: [250, 500],  i: [500, 800],  h: [30, 100] }, // messy (ball+instep)

  // ── Front Kick (Ap) — ball of foot (SOLE) hits target ────────────────────
  // FSR is on top → NOT in contact → f is LOW; use ball piezo for force
  { f: [30, 120],   d: [40, 90],  b: [650, 950],  i: [50, 150],   h: [10, 50]  }, // clean
  { f: [30, 120],   d: [40, 90],  b: [400, 700],  i: [300, 550],  h: [20, 80]  }, // messy (ball+instep)

  // ── Back Kick (Dwi) — heel (SOLE) hits target ─────────────────────────────
  // FSR is on top → NOT in contact → f is LOW; use heel piezo for force
  { f: [30, 120],   d: [70, 130], b: [10, 50],    i: [30, 100],   h: [700, 1050] }, // clean
  { f: [30, 120],   d: [70, 130], b: [150, 400],  i: [50, 200],   h: [500, 850]  }, // messy

  // ── Side Kick (Yeop) — outer blade (SOLE) hits target ────────────────────
  // FSR is on top → NOT in contact → f is LOW; use ball+heel for force
  { f: [30, 120],   d: [80, 150], b: [300, 600],  i: [350, 650],  h: [280, 580]  }, // clean (even)
  { f: [30, 120],   d: [80, 150], b: [500, 800],  i: [400, 700],  h: [150, 400]  }, // ball-dominant
];

// Training sequence — weighted toward roundhouse/front (more common in drills)
const SEQUENCE_WEIGHTS = [0, 0, 2, 3, 4, 5, 6, 7]; // index into KICK_PATTERNS
let mockIdx = 0;

export function generateMockKick() {
  const patIdx = SEQUENCE_WEIGHTS[mockIdx % SEQUENCE_WEIGHTS.length];
  mockIdx++;

  const pat = KICK_PATTERNS[patIdx];
  return {
    f: rand(...pat.f),
    d: rand(...pat.d),
    b: rand(...pat.b),
    i: rand(...pat.i),
    h: rand(...pat.h),
  };
}

export function resetMockSequence() {
  mockIdx = 0;
}

// ── Footwork sensor pattern ───────────────────────────────
// During taekwondo footwork (quick, light steps on ball of foot):
//   • BALL piezo fires — primary contact surface when stepping
//   • instep & heel: near zero — foot barely loaded, no kick force
//   • FSR: very low — body weight distributed, not a strike
//   • duration: longer (step contact) but force very low
//
// Physically: stepping vs kicking produces ~10x lower peak force.
// The BALL piezo dominates because taekwondo footwork stays on ball of foot.
export function generateMockFootwork() {
  return {
    f: rand(40,  150),  // very low FSR — gentle step, not a strike
    d: rand(80,  200),  // longer contact — step holds longer than a kick
    b: rand(200, 600),  // BALL only dominates — ball-of-foot step
    i: rand(0,   60),   // near zero — instep not involved in stepping
    h: rand(0,   40),   // near zero — heel not involved in taekwondo footwork
  };
}

// ── Punch sensor pattern ──────────────────────────────────
// During a punch (stationary stance, arm strike):
//   • Foot is PLANTED on the ground — no kick motion
//   • FSR: low-medium constant — body weight on foot, no strike impulse
//   • All piezos near zero — no impact/vibration reaches the foot
//   • This is a FALSE POSITIVE: sensor triggered by weight shift, not a kick
//
// In a real session, the ESP32 threshold (700 ADC) would usually prevent
// these from being sent at all. But on a sensitive day / slight weight shift,
// they can appear — the IMU Punch class catches and discards them.
export function generateMockPunch() {
  return {
    f: rand(100, 400),  // low-medium FSR — body weight resting, not striking
    d: rand(50,  150),  // moderate duration — weight shift, not a sharp impact
    b: rand(0,   80),   // near zero — no impact on ball
    i: rand(0,   80),   // near zero — no impact on instep
    h: rand(0,   80),   // near zero — no impact on heel
  };
}
