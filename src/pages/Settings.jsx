import React, { useState, useEffect } from 'react';
import { getProfile, saveProfile } from '../db/index.js';
import { DEFAULT_SERVICE_UUID, DEFAULT_CHAR_UUID } from '../services/bluetooth.js';

export default function Settings() {
  const [geminiKey, setGeminiKey] = useState('');
  const [serviceUuid, setServiceUuid] = useState(DEFAULT_SERVICE_UUID);
  const [charUuid, setCharUuid] = useState(DEFAULT_CHAR_UUID);
  const [profile, setProfile] = useState({ name: '', age: '', weight_kg: '', training_months: '' });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const key = localStorage.getItem('kixora_gemini_key') || '';
    const svc = localStorage.getItem('kixora_ble_service') || DEFAULT_SERVICE_UUID;
    const ch  = localStorage.getItem('kixora_ble_char')    || DEFAULT_CHAR_UUID;
    setGeminiKey(key);
    setServiceUuid(svc);
    setCharUuid(ch);
    getProfile().then(p => { if (p) setProfile(p); });
  }, []);

  async function handleSave() {
    localStorage.setItem('kixora_gemini_key', geminiKey.trim());
    localStorage.setItem('kixora_ble_service', serviceUuid.trim());
    localStorage.setItem('kixora_ble_char', charUuid.trim());
    await saveProfile({
      name: profile.name,
      age: parseInt(profile.age) || 0,
      weight_kg: parseFloat(profile.weight_kg) || 70,
      training_months: parseInt(profile.training_months) || 0,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  return (
    <div className="page-content">
      <div className="page-header">
        <h1 className="page-title">Settings</h1>
      </div>

      {/* ─── ATHLETE PROFILE ─── */}
      <div className="section">
        <div className="section-label" style={{ marginBottom: 12 }}>ATHLETE PROFILE</div>
        <div className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <SettingsRow label="Name">
            <input className="input-field" value={profile.name}
              onChange={e => setProfile(p => ({ ...p, name: e.target.value }))} placeholder="Your name" />
          </SettingsRow>
          <div className="grid-2">
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 5 }}>AGE</div>
              <input className="input-field" type="number" value={profile.age}
                onChange={e => setProfile(p => ({ ...p, age: e.target.value }))} placeholder="20" />
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 5 }}>WEIGHT (kg)</div>
              <input className="input-field" type="number" value={profile.weight_kg}
                onChange={e => setProfile(p => ({ ...p, weight_kg: e.target.value }))} placeholder="70" />
            </div>
          </div>
          <SettingsRow label="Training months">
            <input className="input-field" type="number" value={profile.training_months}
              onChange={e => setProfile(p => ({ ...p, training_months: e.target.value }))} placeholder="6" />
          </SettingsRow>
        </div>
      </div>

      {/* ─── GEMINI API ─── */}
      <div className="section">
        <div className="section-label" style={{ marginBottom: 6 }}>GEMINI API KEY</div>
        <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 10, lineHeight: 1.5 }}>
          Free tier: Gemini 2.0 Flash · 15 req/min · No credit card needed.<br/>
          Get your key at{' '}
          <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer"
            style={{ color: 'var(--accent-blue)' }}>aistudio.google.com</a>
        </div>
        <div className="glass-card" style={{ padding: 16 }}>
          <input className="input-field" type="password" value={geminiKey}
            onChange={e => setGeminiKey(e.target.value)} placeholder="AIza..." />
          {geminiKey && (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--accent-green)' }}>✓ API key configured</div>
          )}
        </div>
      </div>

      {/* ─── INSTALL ON PHONE ─── */}
      <div className="section">
        <div className="section-label" style={{ marginBottom: 6 }}>INSTALL ON YOUR PHONE</div>
        <div className="glass-card glow-blue" style={{ padding: 16 }}>
          <div style={{ fontSize: 12, color: 'var(--accent-blue)', fontWeight: 600, marginBottom: 10 }}>
            📱 Android Chrome (Recommended)
          </div>
          {[
            { num: '1', text: 'Make sure your phone & PC are on the same WiFi network' },
            { num: '2', text: 'Open Chrome on Android → type: 192.168.1.6:5173' },
            { num: '3', text: 'Tap the ⋮ menu → "Add to Home Screen" or "Install App"' },
            { num: '4', text: 'Kixora installs as a standalone app (no browser bar!)' },
          ].map(s => (
            <div key={s.num} style={{ display: 'flex', gap: 10, marginBottom: 8, alignItems: 'flex-start' }}>
              <div style={{
                width: 20, height: 20, borderRadius: '50%',
                background: 'rgba(0,212,255,0.15)',
                border: '1px solid rgba(0,212,255,0.3)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 10, fontWeight: 700, color: 'var(--accent-blue)',
                flexShrink: 0, marginTop: 1,
              }}>{s.num}</div>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{s.text}</span>
            </div>
          ))}
          <div style={{
            marginTop: 10, padding: '8px 12px',
            background: 'rgba(255,215,0,0.07)',
            border: '1px solid rgba(255,215,0,0.2)',
            borderRadius: 8, fontSize: 12, color: 'var(--accent-gold)',
          }}>
            ⚡ For real BLE hardware: Chrome on Android requires HTTPS.
            Use ngrok or test mock mode over HTTP.
          </div>
        </div>
      </div>

      {/* ─── HOW IT WORKS ─── */}
      <div className="section">
        <div className="section-label" style={{ marginBottom: 8 }}>HOW DETECTION WORKS</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>

          <div className="glass-card" style={{ padding: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-blue)', marginBottom: 8 }}>
              📍 Sensors
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
              • <strong style={{color:'var(--text-primary)'}}>FSR Force sensor</strong> — on <strong style={{color:'var(--accent-blue)'}}>dorsal (top)</strong> of foot, mid-foot. Measures impact force in Newtons when foot strikes target.<br/>
              • <strong style={{color:'var(--text-primary)'}}>Piezo B</strong> — ball of foot (plantar/sole, front)<br/>
              • <strong style={{color:'var(--text-primary)'}}>Piezo I</strong> — instep (plantar/sole, middle)<br/>
              • <strong style={{color:'var(--text-primary)'}}>Piezo H</strong> — heel (plantar/sole, back)
            </div>
          </div>

          <div className="glass-card" style={{ padding: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-green)', marginBottom: 8 }}>
              ✅ Kick Classification — Rule-based (no ML)
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 10 }}>
              The <strong style={{color:'var(--text-primary)'}}>dominant piezo sensor</strong> determines the kick type.
              Confidence = max_piezo / sum_all_piezos × 100.
              A clean kick fires one sensor clearly. Mixed signals = imprecise technique.
            </div>
            {[
              { kick: 'Dollyo Chagi', zone: 'Instep dominant', source: 'Bercades et al. 2023' },
              { kick: 'Ap Chagi',    zone: 'Ball dominant',   source: 'Blue Dragon TKD; Wiki' },
              { kick: 'Dwi Chagi',   zone: 'Heel dominant',   source: 'TKD Preschool; Wiki' },
              { kick: 'Yeop Chagi',  zone: 'No clear dominant (blade)', source: 'Wasik et al. 2024' },
            ].map(row => (
              <div key={row.kick} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid var(--border)', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 600, minWidth: 90 }}>{row.kick}</span>
                <span style={{ fontSize: 11, color: 'var(--accent-blue)' }}>{row.zone}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ─── BLE CONFIG ─── */}
      <div className="section">
        <div className="section-label" style={{ marginBottom: 6 }}>BLUETOOTH (ESP32-S3)</div>
        <div className="glass-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 5 }}>SERVICE UUID</div>
            <input className="input-field" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}
              value={serviceUuid} onChange={e => setServiceUuid(e.target.value)} />
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 5 }}>CHARACTERISTIC UUID</div>
            <input className="input-field" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}
              value={charUuid} onChange={e => setCharUuid(e.target.value)} />
          </div>
          <div style={{
            padding: '10px 12px', background: 'rgba(0,212,255,0.05)',
            borderRadius: 'var(--radius-sm)', fontSize: 12, color: 'var(--text-dim)',
          }}>
            <strong style={{ color: 'var(--accent-blue)' }}>Packet format (JSON string):</strong><br />
            <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)', fontSize: 11 }}>
              {`{"f":1420,"d":84,"b":45,"i":890,"h":12}`}
            </code><br /><br />
            f=force(N, FSR dorsal) · d=duration(ms)<br />
            b=ball piezo(0-4095) · i=instep piezo · h=heel piezo<br />
            <em>App classifies kick type from dominant piezo — no ML on device needed.</em>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
            Device BLE name must start with <code style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-blue)' }}>"Kixora"</code>
          </div>
        </div>
      </div>

      {/* ─── ABOUT ─── */}
      <div className="section">
        <div className="glass-card" style={{ padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>About Kixora</div>
          <div style={{ fontSize: 12, color: 'var(--text-dim)', lineHeight: 1.6, marginBottom: 10 }}>
            AI-powered taekwondo training assistant · Assistive Technology Project<br />
            Hardware: ESP32-S3 + FSR force sensor + 3× piezoelectric (ball, instep, heel)<br />
            AI: Gemini 2.0 Flash grounded in peer-reviewed biomechanics literature
          </div>
          <div className="divider" />
          <div className="section-label" style={{ marginBottom: 6 }}>CITATIONS</div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {[
              'Gavagan & Sayers 2017', 'Wasik et al. 2024', 'Corcoran et al. 2024',
              'Gabbett 2016', 'Sousa et al. 2022', 'Lewis et al. 2020 (RAG)',
            ].map(c => (
              <span key={c} style={{
                fontSize: 10, color: 'var(--text-dim)',
                background: 'rgba(255,255,255,0.04)',
                padding: '2px 6px', borderRadius: 4,
              }}>{c}</span>
            ))}
          </div>
        </div>
      </div>

      {/* ─── SAVE ─── */}
      <div className="section">
        <button
          className={`btn btn-full ${saved ? 'btn-ghost' : 'btn-primary'}`}
          style={{ height: 52 }}
          onClick={handleSave}
        >
          {saved ? '✓ Saved!' : 'Save Settings'}
        </button>
      </div>
    </div>
  );
}

function SettingsRow({ label, children }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
        {label}
      </div>
      {children}
    </div>
  );
}
