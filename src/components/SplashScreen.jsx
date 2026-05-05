import React, { useEffect, useState } from 'react';

// ─────────────────────────────────────────────────────────
// Kixora Splash Screen
// Shows for ~2.6s on first load, then fades out
// ─────────────────────────────────────────────────────────

export default function SplashScreen({ onDone }) {
  const [phase, setPhase] = useState('in'); // in | out

  useEffect(() => {
    // Start fade-out at 2.2s, call onDone at 2.7s
    const t1 = setTimeout(() => setPhase('out'), 2200);
    const t2 = setTimeout(() => onDone(), 2700);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [onDone]);

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: '#080B14',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
      opacity: phase === 'out' ? 0 : 1,
      transition: 'opacity 0.5s ease',
      userSelect: 'none',
    }}>

      {/* Ambient background glow */}
      <div style={{
        position: 'absolute',
        inset: 0,
        background: `
          radial-gradient(ellipse 70% 50% at 50% 40%, rgba(0,212,255,0.08) 0%, transparent 70%),
          radial-gradient(ellipse 40% 30% at 50% 80%, rgba(255,51,102,0.05) 0%, transparent 60%)
        `,
        pointerEvents: 'none',
      }} />

      {/* Grid lines */}
      <div style={{
        position: 'absolute',
        inset: 0,
        backgroundImage: `
          linear-gradient(rgba(0,212,255,0.03) 1px, transparent 1px),
          linear-gradient(90deg, rgba(0,212,255,0.03) 1px, transparent 1px)
        `,
        backgroundSize: '40px 40px',
        pointerEvents: 'none',
      }} />

      {/* Main content */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 0,
        animation: 'splashIn 0.6s cubic-bezier(0.22,1,0.36,1) forwards',
      }}>

        {/* Logo K */}
        <div style={{ position: 'relative', marginBottom: 24 }}>
          {/* Outer pulse ring */}
          <div style={{
            position: 'absolute',
            inset: -20,
            borderRadius: '50%',
            border: '1px solid rgba(0,212,255,0.2)',
            animation: 'splashRing 2s ease-out infinite',
          }} />
          {/* Inner ring */}
          <div style={{
            position: 'absolute',
            inset: -8,
            borderRadius: '50%',
            border: '1px solid rgba(0,212,255,0.12)',
          }} />
          {/* Logo circle */}
          <div style={{
            width: 96,
            height: 96,
            borderRadius: '50%',
            background: 'linear-gradient(135deg, rgba(0,212,255,0.15), rgba(0,99,204,0.15))',
            border: '1.5px solid rgba(0,212,255,0.4)',
            boxShadow: '0 0 40px rgba(0,212,255,0.25), inset 0 1px 0 rgba(0,212,255,0.2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <span style={{
              fontFamily: "'Outfit', sans-serif",
              fontSize: 52,
              fontWeight: 900,
              background: 'linear-gradient(135deg, #00D4FF, #0099CC)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text',
              lineHeight: 1,
              textShadow: 'none',
            }}>K</span>
          </div>
          {/* Red dot accent (top-right) */}
          <div style={{
            position: 'absolute',
            top: 6,
            right: 6,
            width: 14,
            height: 14,
            borderRadius: '50%',
            background: '#FF3366',
            boxShadow: '0 0 12px rgba(255,51,102,0.8)',
            border: '2px solid #080B14',
            animation: 'splashDot 0.4s 0.8s ease backwards',
          }} />
        </div>

        {/* KIXORA wordmark */}
        <div style={{
          fontSize: 42,
          fontWeight: 900,
          letterSpacing: '6px',
          fontFamily: "'Outfit', sans-serif",
          background: 'linear-gradient(135deg, #F0F4FF 0%, rgba(240,244,255,0.7) 100%)',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          backgroundClip: 'text',
          textTransform: 'uppercase',
          animation: 'splashWord 0.5s 0.25s cubic-bezier(0.22,1,0.36,1) both',
        }}>
          KIXORA
        </div>

        {/* Accent line */}
        <div style={{
          width: 40,
          height: 2,
          background: 'linear-gradient(90deg, transparent, #00D4FF, transparent)',
          margin: '10px 0 14px',
          animation: 'splashLine 0.4s 0.5s ease both',
        }} />

        {/* Slogan */}
        <div style={{
          fontSize: 13,
          fontWeight: 500,
          letterSpacing: '3px',
          color: 'rgba(136,146,170,0.9)',
          textTransform: 'uppercase',
          animation: 'splashWord 0.5s 0.5s cubic-bezier(0.22,1,0.36,1) both',
        }}>
          Train Smart · Kick Hard
        </div>
      </div>

      {/* Bottom loading bar */}
      <div style={{
        position: 'absolute',
        bottom: 48,
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
      }}>
        <div style={{
          width: 120,
          height: 2,
          background: 'rgba(255,255,255,0.06)',
          borderRadius: 999,
          overflow: 'hidden',
        }}>
          <div style={{
            height: '100%',
            background: 'linear-gradient(90deg, #00D4FF, #FF3366)',
            borderRadius: 999,
            animation: 'splashBar 2s ease forwards',
          }} />
        </div>
        <div style={{
          fontSize: 10,
          letterSpacing: '2px',
          color: 'rgba(136,146,170,0.4)',
          fontFamily: "'JetBrains Mono', monospace",
        }}>
          SENSOR-DRIVEN AI
        </div>
      </div>

      <style>{`
        @keyframes splashIn {
          from { opacity: 0; transform: scale(0.95) translateY(10px); }
          to   { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes splashWord {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes splashLine {
          from { opacity: 0; transform: scaleX(0); }
          to   { opacity: 1; transform: scaleX(1); }
        }
        @keyframes splashBar {
          from { width: 0%; }
          to   { width: 100%; }
        }
        @keyframes splashRing {
          0%   { transform: scale(0.85); opacity: 0.6; }
          100% { transform: scale(1.3);  opacity: 0; }
        }
        @keyframes splashDot {
          from { transform: scale(0); opacity: 0; }
          to   { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
