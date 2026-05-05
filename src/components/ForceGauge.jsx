import React, { useEffect, useRef } from 'react';

// ─────────────────────────────────────────────────────────
// Circular force gauge
// Shows current/peak force as a ring with animated fill
// ─────────────────────────────────────────────────────────
export default function ForceGauge({ force = 0, maxForce = 3000, peakForce = 0 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const radius = size * 0.38;
    const lineWidth = size * 0.07;

    ctx.clearRect(0, 0, size, size);

    // Background ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = lineWidth;
    ctx.stroke();

    // Peak ring (lighter)
    if (peakForce > 0) {
      const peakAngle = (peakForce / maxForce) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + peakAngle);
      ctx.strokeStyle = 'rgba(0,212,255,0.2)';
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }

    // Active force ring
    if (force > 0) {
      const angle = Math.min(force / maxForce, 1) * Math.PI * 2;
      const gradient = ctx.createLinearGradient(cx - radius, cy, cx + radius, cy);
      gradient.addColorStop(0, '#00D4FF');
      gradient.addColorStop(0.5, '#0099CC');
      gradient.addColorStop(1, '#FF3366');

      ctx.beginPath();
      ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + angle);
      ctx.strokeStyle = gradient;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Glow at tip
      const tipX = cx + radius * Math.cos(-Math.PI / 2 + angle);
      const tipY = cy + radius * Math.sin(-Math.PI / 2 + angle);
      const glow = ctx.createRadialGradient(tipX, tipY, 0, tipX, tipY, lineWidth);
      glow.addColorStop(0, 'rgba(0,212,255,0.8)');
      glow.addColorStop(1, 'rgba(0,212,255,0)');
      ctx.beginPath();
      ctx.arc(tipX, tipY, lineWidth, 0, Math.PI * 2);
      ctx.fillStyle = glow;
      ctx.fill();
    }

    // Center text
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const forceText = force > 0 ? `${force}` : '--';
    ctx.fillStyle = force > 0 ? '#F0F4FF' : '#4A5568';
    ctx.font = `bold ${size * 0.14}px 'JetBrains Mono', monospace`;
    ctx.fillText(forceText, cx, cy - size * 0.04);

    ctx.fillStyle = '#8892AA';
    ctx.font = `${size * 0.07}px 'Outfit', sans-serif`;
    ctx.fillText('Newton', cx, cy + size * 0.1);

  }, [force, peakForce, maxForce]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <canvas
        ref={canvasRef}
        width={200}
        height={200}
        style={{ width: '100%', maxWidth: 200 }}
      />
      {peakForce > 0 && (
        <div style={{ textAlign: 'center' }}>
          <span style={{ color: 'var(--text-dim)', fontSize: 11 }}>SESSION PEAK </span>
          <span style={{
            color: 'var(--accent-blue)',
            fontFamily: 'var(--font-mono)',
            fontSize: 13,
            fontWeight: 600,
          }}>{peakForce}N</span>
        </div>
      )}
    </div>
  );
}
