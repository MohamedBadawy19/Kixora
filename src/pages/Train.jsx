import React, { useState, useEffect, useRef, useCallback } from 'react';
import ForceGauge from '../components/ForceGauge.jsx';
import FootMap from '../components/FootMap.jsx';
import { KICK_TYPES, computeFatigueIndex, formatDuration, getACWRZone, classifyKick, piezosToZones, estimateForce } from '../utils/metrics.js';
import { generateMockKick, generateMockFootwork, generateMockPunch, resetMockSequence } from '../utils/mockData.js';
import { connectBluetooth, disconnectBluetooth } from '../services/bluetooth.js';
import { initIMU, startIMUCollection, stopIMUCollection, startMockIMU, stopMockIMU, getMotionClass, getBlockedCount, resetBlockedCount, isFootwork, isPunch } from '../services/imu.js';
import { createSession, endSession, addKick, saveSessionNote } from '../db/index.js';
import { generateSessionNote } from '../services/gemini.js';

const MOCK_INTERVAL_MS = 2000;

export default function Train({ onSessionComplete }) {
  const [state, setState] = useState('idle'); // idle | connecting | active | ending | done
  const [mode, setMode] = useState(null);
  const [bleMsg, setBleMsg] = useState('');
  const [lastKick, setLastKick] = useState(null);
  const [kickCounts, setKickCounts] = useState({ dollyo_chagi: 0, ap_chagi: 0, yeop_chagi: 0, dwi_chagi: 0 });
  const [totalKicks, setTotalKicks] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [peakForce, setPeakForce] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [fatigueIndex, setFatigueIndex] = useState(null);
  const [flash, setFlash] = useState(false);
  const [imuReady, setImuReady] = useState(false);     // model loaded?
  const [imuClass, setImuClass] = useState(null);      // live motion label
  const [blockedCount, setBlockedCount] = useState(0); // kicks blocked by IMU

  const sessionIdRef = useRef(null);
  const kicksRef = useRef([]);
  const startRef = useRef(null);
  const mockTimer = useRef(null);
  const elapsedTimer = useRef(null);
  const imuTimer = useRef(null);
  const peakRef = useRef(0);

  const handleKick = useCallback(async (kickData) => {
    const sid = sessionIdRef.current;
    if (!sid) return;
    await addKick(sid, kickData);

    kicksRef.current.push(kickData);
    if (kickData.peak_force_n > peakRef.current) {
      peakRef.current = kickData.peak_force_n;
      setPeakForce(kickData.peak_force_n);
    }

    setLastKick(kickData);
    setFlash(true);
    setTimeout(() => setFlash(false), 350);
    setKickCounts(p => ({ ...p, [kickData.kick_type]: (p[kickData.kick_type] || 0) + 1 }));
    setTotalKicks(p => p + 1);
    if (kickData.zone_correct) setCorrectCount(p => p + 1);

    const fi = computeFatigueIndex(kicksRef.current);
    if (fi !== null) setFatigueIndex(fi);
  }, []);

  // ─── START ────────────────────────────────────────────
  async function startSession(m) {
    setMode(m);
    setState('connecting');
    resetMockSequence();
    kicksRef.current = [];
    peakRef.current = 0;

    const sid = await createSession();
    sessionIdRef.current = sid;
    startRef.current = Date.now();

    if (m === 'ble') {
      try {
        setBleMsg('Scanning...');
        const name = await connectBluetooth(handleKick, () => setState('idle'));
        setBleMsg(`Connected: ${name}`);
      } catch (e) {
        setBleMsg(e.message);
        setState('idle');
        return;
      }
    }

    // Start IMU — real sensors for BLE, mock cycle for test mode
    if (m === 'mock') {
      startMockIMU();         // cycles Kick(5s) → Footwork(3s) automatically
      setImuReady(true);
    } else {
      // Must be inside user gesture for iOS 13+
      startIMUCollection();
    }

    setState('active');
    setElapsed(0);
    setKickCounts({ dollyo_chagi: 0, ap_chagi: 0, yeop_chagi: 0, dwi_chagi: 0 });
    setTotalKicks(0);
    setCorrectCount(0);
    setPeakForce(0);
    setFatigueIndex(null);
    setLastKick(null);
    setBlockedCount(0);
    resetBlockedCount();

    elapsedTimer.current = setInterval(() => setElapsed(Date.now() - startRef.current), 1000);
    // Poll IMU class + blocked count every 500ms
    imuTimer.current = setInterval(() => {
      setImuClass(getMotionClass());
      setBlockedCount(getBlockedCount());
    }, 500);

    if (m === 'mock') {
      // Immediately fire first sensor event, then interval
      setTimeout(() => fireMockSensorEvent(), 600);
      mockTimer.current = setInterval(() => fireMockSensorEvent(), MOCK_INTERVAL_MS);
    }
  }

  // ─── MOCK SENSOR EVENT ────────────────────────────────
  // Mirrors what the real BLE bluetooth.js handler does:
  //   isFootwork() → discard (ball-only step, low force)
  //   isPunch()    → discard (foot planted, near-zero piezos)
  //   else         → classify and record as a kick
  function fireMockSensorEvent() {
    if (isFootwork()) {
      console.debug('[Mock] Discarded — IMU: Footwork (ball-only step)');
      return; // blocked — blockedCount updated by isFootwork() internally
    }
    if (isPunch()) {
      console.debug('[Mock] Discarded — IMU: Punch (foot planted, near-zero piezos)');
      return; // blocked — blockedCount updated by isPunch() internally
    }
    handleKick(buildKickFromMock());
  }

  function buildKickFromMock() {
    const raw = generateMockKick();
    const piezos = { b: raw.b, i: raw.i, h: raw.h };
    const { kick_type, confidence, dominant_zone, zone_correct } = classifyKick(piezos);
    if (!kick_type) return buildKickFromMock(); // retry if noise
    const zones      = piezosToZones(piezos);
    const peakForce  = estimateForce(kick_type, raw.f, piezos);
    const impulse_ns = peakForce * raw.d;
    return {
      kick_type,
      peak_force_n: peakForce,
      duration_ms: raw.d,
      impulse_ns,
      raw_piezos: piezos,
      zones,
      classification_confidence: confidence,
      dominant_zone,
      zone_correct,
    };
  }

  // ─── STOP ─────────────────────────────────────────────
  async function stopSession() {
    setState('ending');
    clearInterval(mockTimer.current);
    clearInterval(elapsedTimer.current);
    if (mode === 'ble') disconnectBluetooth();
    clearInterval(imuTimer.current);
    if (mode === 'mock') stopMockIMU(); else stopIMUCollection();
    setImuClass(null);

    const duration = Date.now() - startRef.current;
    const summary = await endSession(sessionIdRef.current, duration);
    const note = await generateSessionNote({ ...summary, duration_ms: duration }, kicksRef.current);
    if (note) await saveSessionNote(sessionIdRef.current, note);

    setState('done');
    if (onSessionComplete) onSessionComplete(sessionIdRef.current, note);
  }

  // ─── IMU INIT (silent, on mount) ──────────────────────
  useEffect(() => {
    initIMU().then(ok => setImuReady(ok));
    return () => {
      clearInterval(mockTimer.current);
      clearInterval(elapsedTimer.current);
      clearInterval(imuTimer.current);
      stopIMUCollection();
    };
  }, []);

  const accuracy = totalKicks > 0 ? Math.round((correctCount / totalKicks) * 100) : 0;

  // ─── IDLE ─────────────────────────────────────────────
  if (state === 'idle' || state === 'connecting') {
    return (
      <div className="page-content" style={{ padding: '0 16px' }}>
        <div style={{ padding: '24px 0 16px', textAlign: 'center' }}>
          <div style={{ fontSize: 11, color: 'var(--text-dim)', letterSpacing: '3px', marginBottom: 8 }}>KIXORA</div>
          <h1 className="page-title" style={{ fontSize: 28 }}>Ready to Train</h1>
          <p style={{ color: 'var(--text-dim)', fontSize: 13, marginTop: 6 }}>
            Smart sock · Force + 3 piezo sensors · Real-time AI coaching
          </p>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', margin: '16px 0' }}>
          <div className="animate-float" style={{ opacity: 0.5 }}>
            <FootMap zones={{ ball: 0, instep: 0, heel: 0 }} />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 }}>
          <button className="btn btn-primary btn-full" style={{ height: 58 }}
            onClick={() => startSession('ble')} disabled={state === 'connecting'}>
            {state === 'connecting' && mode === 'ble'
              ? <><span className="spinner" /> {bleMsg || 'Connecting...'}</>
              : <>📡 Connect Sock (Bluetooth)</>}
          </button>
          <button className="btn btn-ghost btn-full" style={{ height: 58 }}
            onClick={() => startSession('mock')} disabled={state === 'connecting'}>
            {state === 'connecting' && mode === 'mock'
              ? <><span className="spinner" /> Starting...</>
              : <>🧪 Test with Mock Data</>}
          </button>
        </div>

        {bleMsg && mode === 'ble' && state === 'idle' && (
          <div style={{ marginTop: 12, padding: '10px 14px', background: 'rgba(255,51,102,0.08)', border: '1px solid rgba(255,51,102,0.2)', borderRadius: 10, color: 'var(--accent-red)', fontSize: 13 }}>
            {bleMsg}
          </div>
        )}

        <div className="glass-card" style={{ padding: 14, marginTop: 20 }}>
          <div className="section-label" style={{ marginBottom: 8 }}>WHAT GETS MEASURED</div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
            • <strong style={{ color: 'var(--text-primary)' }}>Impact Force (N)</strong> — FSR sensor on dorsal foot<br />
            • <strong style={{ color: 'var(--text-primary)' }}>Kick Type</strong> — classified from dominant piezo sensor<br />
            • <strong style={{ color: 'var(--text-primary)' }}>Contact Accuracy</strong> — how cleanly one zone dominates<br />
            • <strong style={{ color: 'var(--text-primary)' }}>Fatigue</strong> — rolling force drop vs session peak
          </div>
        </div>
      </div>
    );
  }

  // ─── DONE ─────────────────────────────────────────────
  if (state === 'done' || state === 'ending') {
    return (
      <div className="page-content" style={{ padding: '32px 16px', textAlign: 'center' }}>
        <div style={{ fontSize: 52, marginBottom: 8 }}>🥋</div>
        <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>Session Complete!</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 20 }}>
          {formatDuration(elapsed)} · {totalKicks} kicks
        </p>
        <div className="grid-2" style={{ marginBottom: 16 }}>
          <div className="glass-card glow-blue" style={{ padding: 16, textAlign: 'center' }}>
            <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--accent-blue)', fontFamily: 'var(--font-mono)' }}>{accuracy}%</div>
            <div className="metric-label">Contact Quality</div>
          </div>
          <div className="glass-card" style={{ padding: 16, textAlign: 'center' }}>
            <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)' }}>{peakForce}N</div>
            <div className="metric-label">Peak Force</div>
          </div>
        </div>
        {state === 'ending' && (
          <div style={{ color: 'var(--text-dim)', fontSize: 13, marginBottom: 12 }}>
            <span className="spinner" /> Generating coaching notes...
          </div>
        )}
        <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 20 }}>
          Coaching notes ready in the <strong>Coach AI</strong> tab.
        </p>
        <button className="btn btn-primary btn-full"
          onClick={() => { setState('idle'); }}>
          Start New Session
        </button>
      </div>
    );
  }

  // ─── ACTIVE HUD ───────────────────────────────────────
  return (
    <div className="page-content" style={{ padding: '0 12px' }}>
      {/* Timer + accuracy + IMU badge */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 4px 8px' }}>
        <div>
          <div className="section-label">ELAPSED</div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700, color: 'var(--accent-blue)' }}>
            {formatDuration(elapsed)}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <span className={`badge ${mode === 'mock' ? 'badge-gold' : 'badge-green'}`}>
            {mode === 'mock' ? '🧪 MOCK' : '📡 LIVE'}
          </span>
          {/* IMU live motion badge */}
          {imuReady && imuClass && (
            <span style={{
              fontSize: 10, padding: '2px 8px', borderRadius: 6, fontWeight: 700, letterSpacing: '0.5px',
              background: imuClass === 'Footwork'
                ? 'rgba(255,215,0,0.15)' : imuClass === 'Kick'
                ? 'rgba(0,212,255,0.15)' : 'rgba(168,85,247,0.15)',
              color: imuClass === 'Footwork'
                ? 'var(--accent-gold)' : imuClass === 'Kick'
                ? 'var(--accent-blue)' : '#A855F7',
              border: '1px solid currentColor',
            }}>
              {imuClass === 'Footwork' ? '🚶' : imuClass === 'Kick' ? '🦵' : '👊'} {imuClass.toUpperCase()}
            </span>
          )}
          {imuReady && !imuClass && (
            <span style={{ fontSize: 10, color: 'var(--text-dim)' }}>IMU warming...</span>
          )}
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="section-label">QUALITY</div>
          <div style={{
            fontFamily: 'var(--font-mono)', fontSize: 20, fontWeight: 700,
            color: accuracy >= 75 ? 'var(--accent-green)' : accuracy >= 55 ? 'var(--accent-gold)' : 'var(--accent-red)',
          }}>{accuracy}%</div>
        </div>
      </div>

      {/* Force gauge + foot map */}
      <div className="glass-card" style={{
        padding: '18px 14px', marginBottom: 10,
        display: 'flex', alignItems: 'center', justifyContent: 'space-around',
        borderColor: flash ? 'rgba(0,212,255,0.4)' : 'var(--border)',
        transition: 'border-color 0.3s',
      }}>
        <ForceGauge force={lastKick?.peak_force_n || 0} maxForce={3000} peakForce={peakForce} />
        <FootMap zones={lastKick?.zones || {}} kickType={lastKick?.kick_type} zoneCorrect={lastKick?.zone_correct ?? null} />
      </div>

      {/* Last kick detail */}
      {lastKick && (
        <div className="glass-card" style={{ padding: '10px 14px', marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{
            background: KICK_TYPES[lastKick.kick_type]?.color + '22',
            color: KICK_TYPES[lastKick.kick_type]?.color,
            fontWeight: 700, fontSize: 14,
            padding: '4px 12px', borderRadius: 8,
          }}>
            {KICK_TYPES[lastKick.kick_type]?.fullName}
          </span>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>ZONE CONFIDENCE</div>
            <div style={{
              fontFamily: 'var(--font-mono)', fontSize: 14,
              color: lastKick.classification_confidence > 70 ? 'var(--accent-green)' : 'var(--accent-gold)',
            }}>
              {lastKick.classification_confidence}%
            </div>
          </div>
        </div>
      )}

      {/* Kick counters */}
      <div className="grid-2" style={{ marginBottom: 10 }}>
        {Object.entries(KICK_TYPES).map(([kt, cfg]) => (
          <div key={kt} className="glass-card" style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>{cfg.label}</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 22, fontWeight: 800, color: cfg.color }}>
                {kickCounts[kt]}
              </div>
            </div>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: cfg.color, opacity: kickCounts[kt] > 0 ? 1 : 0.15, boxShadow: `0 0 6px ${cfg.color}` }} />
          </div>
        ))}
      </div>

      {/* IMU mock debug panel — only in mock mode */}
      {mode === 'mock' && imuReady && (
        <div style={{
          padding: '8px 14px', marginBottom: 10, borderRadius: 10, fontSize: 12,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          background: imuClass === 'Footwork'
            ? 'rgba(255,215,0,0.08)' : imuClass === 'Punch'
            ? 'rgba(168,85,247,0.08)' : 'rgba(0,212,255,0.08)',
          border: `1px solid ${
            imuClass === 'Footwork' ? 'rgba(255,215,0,0.25)'
            : imuClass === 'Punch'  ? 'rgba(168,85,247,0.25)'
            : 'rgba(0,212,255,0.2)'}`,
        }}>
          <span style={{ color: 'var(--text-secondary)' }}>
            🧠 IMU: <strong style={{
              color: imuClass === 'Footwork' ? 'var(--accent-gold)'
                   : imuClass === 'Punch'    ? '#A855F7'
                   : 'var(--accent-blue)',
            }}>
              {imuClass === 'Footwork' ? '🚶 FOOTWORK — blocked'
               : imuClass === 'Punch'  ? '👊 PUNCH — blocked'
               :                         '🦵 KICK — allowed'}
            </strong>
          </span>
          <span style={{ color: 'var(--accent-red)', fontFamily: 'var(--font-mono)' }}>
            {blockedCount} blocked
          </span>
        </div>
      )}

      {/* Fatigue warning */}
      {fatigueIndex !== null && fatigueIndex < 85 && (
        <div style={{ padding: '10px 14px', background: 'rgba(255,215,0,0.08)', border: '1px solid rgba(255,215,0,0.25)', borderRadius: 10, marginBottom: 10, fontSize: 13, color: 'var(--accent-gold)' }}>
          ⚡ Fatigue detected — last 5 kicks are {100 - fatigueIndex}% below your peak
        </div>
      )}

      {/* Stats row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 4px', marginBottom: 14, fontSize: 12, color: 'var(--text-secondary)' }}>
        <span>{totalKicks} kicks total</span>
        <span style={{ color: 'var(--accent-green)' }}>{correctCount} clean</span>
        <span style={{ color: 'var(--accent-red)' }}>{totalKicks - correctCount} imprecise</span>
      </div>

      <button className="btn btn-danger btn-full" style={{ height: 54 }} onClick={stopSession}>
        ⏹ End Session
      </button>
    </div>
  );
}
