// ─────────────────────────────────────────────────────────
// Kick Classification — Rule-based (NO ML required)
// Uses raw piezo amplitude values from ESP32-S3
//
// SENSOR SETUP:
//   FSR (force sensor) — DORSAL (top) of foot, mid-foot
//     → measures impact force when foot strikes target
//   Piezo B — BALL of foot (plantar, front)
//   Piezo I — INSTEP (plantar, middle)
//   Piezo H — HEEL (plantar, back)
//
// CLASSIFICATION LOGIC:
//   Dominant sensor = kick type. Confidence = dominance ratio.
//   Source: striking surface definitions per kick:
//     Roundhouse → Instep  (Bercades et al. 2023; Wikipedia TKD)
//     Front Kick → Ball    (Blue Dragon TKD; Wikipedia TKD)
//     Back Kick  → Heel    (Taekwondo Preschool; Wikipedia TKD)
//     Side Kick  → Blade (no single sensor dominant; Wasik et al. 2024)
// ─────────────────────────────────────────────────────────

export const KICK_TYPES = {
  dollyo_chagi: { label: 'Roundhouse', fullName: 'Roundhouse Kick', dominantSensor: 'instep', color: '#00D4FF' },
  ap_chagi:     { label: 'Front',      fullName: 'Front Kick',      dominantSensor: 'ball',   color: '#FF3366' },
  yeop_chagi:   { label: 'Side',       fullName: 'Side Kick',       dominantSensor: 'blade',  color: '#FFD700' },
  dwi_chagi:    { label: 'Back',       fullName: 'Back Kick',       dominantSensor: 'heel',   color: '#A855F7' },
};

const NOISE_FLOOR = 80; // raw ADC units below which = no real contact
const CLEAN_THRESHOLD = 0.55; // dominance ratio for a "clean" single-zone strike

// ─── CORE: classify kick from raw piezo values ────────────
export function classifyKick(rawPiezos) {
  const b = rawPiezos.b || 0;
  const i = rawPiezos.i || 0;
  const h = rawPiezos.h || 0;
  const total = b + i + h;

  // No meaningful contact
  if (total < NOISE_FLOOR) {
    return { kick_type: null, confidence: 0, dominant_zone: null, zone_correct: false };
  }

  const max = Math.max(b, i, h);
  const dominanceRatio = max / total;
  const confidence = Math.round(dominanceRatio * 100);

  // Yeop Chagi: no sensor clearly dominates (blade distributes across foot)
  if (dominanceRatio < CLEAN_THRESHOLD) {
    return {
      kick_type: 'yeop_chagi',
      confidence,
      dominant_zone: 'blade',
      // zone_correct: clean contact for yeop means even distribution
      zone_correct: dominanceRatio < 0.45, // truly even = correct yeop
    };
  }

  // Clear dominant sensor → classify
  if (i >= b && i >= h) {
    return { kick_type: 'dollyo_chagi', confidence, dominant_zone: 'instep', zone_correct: confidence > 60 };
  }
  if (b > i && b >= h) {
    return { kick_type: 'ap_chagi', confidence, dominant_zone: 'ball', zone_correct: confidence > 60 };
  }
  // h > b && h > i
  return { kick_type: 'dwi_chagi', confidence, dominant_zone: 'heel', zone_correct: confidence > 60 };
}

// ─── Convert raw piezos to binary zones (for display) ────
export function piezosToZones(rawPiezos, threshold = NOISE_FLOOR) {
  return {
    ball:   (rawPiezos.b || 0) > threshold ? 1 : 0,
    instep: (rawPiezos.i || 0) > threshold ? 1 : 0,
    heel:   (rawPiezos.h || 0) > threshold ? 1 : 0,
  };
}

// ─── ACWR Risk Zone (Gabbett 2016, Br J Sports Med 50:273) ─
export function getACWRZone(acwr) {
  if (acwr === null || acwr === undefined) return null;
  if (acwr > 1.5)  return { label: 'High Risk', color: '#FF3366', text: 'Too much too fast. Rest or reduce intensity.' };
  if (acwr > 1.3)  return { label: 'Caution',   color: '#FFD700', text: 'Pushing the limit. Monitor fatigue.' };
  if (acwr >= 0.8) return { label: 'Optimal',   color: '#00FF88', text: 'Training load in the sweet spot.' };
  return { label: 'Underloaded', color: '#00D4FF', text: 'You can push harder this session.' };
}

// ─── Fatigue Index (Moreira et al. 2022) ─────────────────
export function computeFatigueIndex(kicks) {
  if (kicks.length < 10) return null;
  const forces = kicks.map(k => k.peak_force_n).filter(Boolean);
  if (forces.length < 10) return null;
  const sessionPeak = Math.max(...forces);
  const last5Avg = forces.slice(-5).reduce((a, b) => a + b, 0) / 5;
  return Math.round((last5Avg / sessionPeak) * 100);
}

// ─── Helpers ──────────────────────────────────────────────
export function formatDuration(ms) {
  const totalSec = Math.floor((ms || 0) / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

export function formatDate(isoString) {
  if (!isoString) return '';
  return new Date(isoString).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Estimate the peak force of a kick, accounting for FSR placement.
 *
 * The FSR is on the DORSAL (top) of the foot, stacked under the instep piezo.
 * It only gets compressed when the TOP of the foot contacts the target.
 *
 *   Roundhouse kick  → instep (top) hits target → FSR compresses → f is accurate
 *   Front kick       → ball of foot (sole) hits → FSR not in contact → f is LOW
 *   Back kick        → heel (sole) hits         → FSR not in contact → f is LOW
 *   Side kick        → outer blade (sole) hits  → FSR not in contact → f is LOW
 *
 * Fix: for non-roundhouse kicks, use the dominant piezo ADC value as the
 * force proxy. Piezos (0-4095 ADC) and FSR share the same ADC range so
 * they are directly comparable as relative force indicators.
 *
 * @param {string} kick_type  - one of the KICK_TYPES keys
 * @param {number} fsr        - raw FSR ADC value from packet.f
 * @param {{ b, i, h }} p     - raw piezo ADC values from packet
 * @returns {number}          - best force estimate in ADC units
 */
export function estimateForce(kick_type, fsr, p) {
  switch (kick_type) {
    case 'dollyo_chagi':  // Roundhouse — instep (top) hits, FSR is accurate
      return Math.max(fsr, p.i);           // FSR dominates; fallback to instep piezo

    case 'ap_chagi':      // Front kick — ball of foot (sole) hits, FSR underestimates
      return Math.max(fsr, p.b);           // ball piezo is the reliable signal

    case 'dwi_chagi':     // Back kick — heel (sole) hits, FSR underestimates
      return Math.max(fsr, p.h);           // heel piezo is the reliable signal

    case 'yeop_chagi':    // Side kick — outer blade (sole), FSR underestimates
      return Math.max(fsr, p.b, p.h);      // blade = between ball and heel zones

    default:
      return Math.max(fsr, p.b, p.i, p.h); // unknown type: take the highest reading
  }
}
