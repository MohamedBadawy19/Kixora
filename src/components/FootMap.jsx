import React from 'react';

// ─────────────────────────────────────────────────────────
// Foot map — shows which sensors fired on last kick
// Zones: ball (front), instep (mid), heel (back)
// Based on literature zone mapping
// ─────────────────────────────────────────────────────────

const ZONE_COLORS = {
  active_correct: '#00FF88',
  active_wrong:   '#FF3366',
  inactive:       'rgba(255,255,255,0.06)',
};

export default function FootMap({ zones = {}, kickType = null, zoneCorrect = null }) {
  const { ball = 0, instep = 0, heel = 0 } = zones;

  function zoneColor(fired) {
    if (!fired) return ZONE_COLORS.inactive;
    if (zoneCorrect === null) return 'rgba(0,212,255,0.6)';
    return zoneCorrect ? ZONE_COLORS.active_correct : ZONE_COLORS.active_wrong;
  }

  const ballColor   = zoneColor(ball);
  const instepColor = zoneColor(instep);
  const heelColor   = zoneColor(heel);

  const glowColor = zoneCorrect === null
    ? 'rgba(0,212,255,0.4)'
    : zoneCorrect
      ? 'rgba(0,255,136,0.4)'
      : 'rgba(255,51,102,0.4)';

  const hasAnyFire = ball || instep || heel;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
      <div style={{
        fontSize: 10,
        color: 'var(--text-dim)',
        letterSpacing: '1px',
        textTransform: 'uppercase',
        fontWeight: 600,
      }}>Contact Zones</div>

      <div style={{ position: 'relative', width: 80, height: 160 }}>
        <svg viewBox="0 0 80 160" width="80" height="160">
          {/* Foot outline */}
          <ellipse cx="40" cy="80" rx="32" ry="72" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.1)" strokeWidth="1"/>

          {/* Ball zone (top 30%) */}
          <ellipse cx="40" cy="34"
            rx="24" ry="20"
            fill={ballColor}
            style={{ filter: ball ? `drop-shadow(0 0 8px ${glowColor})` : 'none', transition: 'fill 0.3s' }}
          />
          <text x="40" y="38" textAnchor="middle" fontSize="8" fill={ball ? '#080B14' : '#4A5568'} fontFamily="Outfit" fontWeight="600">BALL</text>

          {/* Instep zone (middle 40%) */}
          <ellipse cx="40" cy="80"
            rx="26" ry="24"
            fill={instepColor}
            style={{ filter: instep ? `drop-shadow(0 0 8px ${glowColor})` : 'none', transition: 'fill 0.3s' }}
          />
          <text x="40" y="84" textAnchor="middle" fontSize="8" fill={instep ? '#080B14' : '#4A5568'} fontFamily="Outfit" fontWeight="600">INSTEP</text>

          {/* Heel zone (bottom 30%) */}
          <ellipse cx="40" cy="130"
            rx="22" ry="18"
            fill={heelColor}
            style={{ filter: heel ? `drop-shadow(0 0 8px ${glowColor})` : 'none', transition: 'fill 0.3s' }}
          />
          <text x="40" y="134" textAnchor="middle" fontSize="8" fill={heel ? '#080B14' : '#4A5568'} fontFamily="Outfit" fontWeight="600">HEEL</text>
        </svg>

        {/* Pulse ring when kick fires */}
        {hasAnyFire && (
          <div style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 80,
            height: 160,
            borderRadius: '50%',
            border: `2px solid ${glowColor}`,
            animation: 'pulse-ring 0.8s ease-out',
            pointerEvents: 'none',
          }} />
        )}
      </div>

      {/* Zone correctness label */}
      {kickType && zoneCorrect !== null && (
        <div style={{
          padding: '4px 12px',
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 700,
          background: zoneCorrect ? 'rgba(0,255,136,0.12)' : 'rgba(255,51,102,0.12)',
          color: zoneCorrect ? 'var(--accent-green)' : 'var(--accent-red)',
          border: `1px solid ${zoneCorrect ? 'rgba(0,255,136,0.3)' : 'rgba(255,51,102,0.3)'}`,
        }}>
          {zoneCorrect ? '✓ Correct Zone' : '✗ Wrong Zone'}
        </div>
      )}
    </div>
  );
}
