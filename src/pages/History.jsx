import React, { useState, useEffect } from 'react';
import {
  Chart as ChartJS,
  CategoryScale, LinearScale, PointElement, LineElement,
  BarElement, ArcElement, Tooltip, Legend, Filler,
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import { getSessions, getTrendData } from '../db/index.js';
import { formatDate, formatDuration, getACWRZone, KICK_TYPES } from '../utils/metrics.js';

ChartJS.register(
  CategoryScale, LinearScale, PointElement, LineElement,
  BarElement, ArcElement, Tooltip, Legend, Filler,
);

const CHART_DEFAULTS = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: '#0F1420',
      borderColor: 'rgba(0,212,255,0.3)',
      borderWidth: 1,
      titleColor: '#F0F4FF',
      bodyColor: '#8892AA',
      padding: 10,
      cornerRadius: 8,
    },
  },
  scales: {
    x: {
      ticks: { color: '#4A5568', font: { size: 10, family: 'Outfit' } },
      grid: { color: 'rgba(255,255,255,0.04)' },
      border: { color: 'rgba(255,255,255,0.06)' },
    },
    y: {
      ticks: { color: '#4A5568', font: { size: 10, family: 'Outfit' } },
      grid: { color: 'rgba(255,255,255,0.04)' },
      border: { color: 'rgba(255,255,255,0.06)' },
    },
  },
};

export default function History() {
  const [sessions, setSessions] = useState([]);
  const [trendData, setTrendData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('sessions');

  useEffect(() => {
    async function load() {
      const [sess, trend] = await Promise.all([
        getSessions(20),
        getTrendData('dollyo_chagi', 10),
      ]);
      setSessions(sess);
      setTrendData(trend);
      setLoading(false);
    }
    load();
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh' }}>
        <span className="spinner" />
      </div>
    );
  }

  const labels = trendData.map(d => d.date.slice(5)); // MM-DD
  const forceData = trendData.map(d => d.force);
  const accuracyData = trendData.map(d => d.accuracy);
  const acwrData = trendData.map(d => d.acwr || 0);

  return (
    <div className="page-content">
      {/* Header */}
      <div className="page-header">
        <h1 className="page-title">History</h1>
        <span style={{ color: 'var(--text-dim)', fontSize: 13 }}>{sessions.length} sessions</span>
      </div>

      {/* Tab switcher */}
      <div style={{
        display: 'flex',
        gap: 8,
        padding: '0 16px',
        marginBottom: 16,
      }}>
        {['sessions', 'trends'].map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            style={{
              padding: '8px 20px',
              borderRadius: 999,
              border: '1px solid',
              borderColor: activeTab === tab ? 'var(--accent-blue)' : 'var(--border)',
              background: activeTab === tab ? 'rgba(0,212,255,0.12)' : 'transparent',
              color: activeTab === tab ? 'var(--accent-blue)' : 'var(--text-secondary)',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'var(--font-main)',
              textTransform: 'capitalize',
            }}
          >{tab}</button>
        ))}
      </div>

      {sessions.length === 0 && (
        <div style={{ textAlign: 'center', padding: '60px 20px' }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>🥋</div>
          <div style={{ color: 'var(--text-secondary)' }}>No sessions yet. Start your first training!</div>
        </div>
      )}

      {/* ─── SESSIONS TAB ─── */}
      {activeTab === 'sessions' && sessions.length > 0 && (
        <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sessions.map((s, i) => {
            const acwrZone = getACWRZone(s.acwr);
            const breakdown = s.kick_breakdown || {};
            return (
              <div
                key={s.id}
                className="glass-card animate-slide-up"
                style={{
                  padding: '16px',
                  animationDelay: `${i * 0.04}s`,
                  cursor: 'pointer',
                }}
              >
                {/* Top row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 2 }}>Session #{s.id}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{formatDate(s.date)}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {acwrZone && (
                      <span style={{
                        fontSize: 10, fontWeight: 700,
                        color: acwrZone.color,
                        background: acwrZone.color + '22',
                        padding: '3px 8px',
                        borderRadius: 999,
                        border: `1px solid ${acwrZone.color}44`,
                      }}>
                        ACWR {s.acwr} — {acwrZone.label}
                      </span>
                    )}
                  </div>
                </div>

                {/* Stats row */}
                <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
                  <MetricMini value={s.total_kicks || 0} label="Kicks" color="var(--text-primary)" />
                  <MetricMini value={`${s.contact_accuracy_pct || 0}%`} label="Accuracy" color="var(--accent-blue)" />
                  <MetricMini value={`${s.avg_force_n || 0}N`} label="Avg Force" color="var(--accent-gold)" />
                  <MetricMini value={formatDuration(s.duration_ms || 0)} label="Duration" color="var(--text-secondary)" />
                </div>

                {/* Kick breakdown mini bars */}
                <div style={{ display: 'flex', gap: 6 }}>
                  {Object.entries(KICK_TYPES).map(([kt, cfg]) => {
                    const count = breakdown[kt] || 0;
                    const total = s.total_kicks || 1;
                    const pct = (count / total) * 100;
                    return (
                      <div key={kt} style={{ flex: 1 }}>
                        <div style={{ fontSize: 9, color: 'var(--text-dim)', marginBottom: 3 }}>{cfg.label}</div>
                        <div style={{ height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.06)' }}>
                          <div style={{
                            height: '100%',
                            width: `${pct}%`,
                            background: cfg.color,
                            borderRadius: 2,
                            transition: 'width 0.4s ease',
                          }} />
                        </div>
                        <div style={{ fontSize: 10, color: cfg.color, marginTop: 2, fontWeight: 600 }}>{count}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ─── TRENDS TAB ─── */}
      {activeTab === 'trends' && trendData.length > 0 && (
        <div style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Force trend */}
          <div className="glass-card" style={{ padding: 16 }}>
            <div className="section-label" style={{ marginBottom: 12 }}>AVG FORCE TREND (N)</div>
            <div style={{ height: 140 }}>
              <Line
                data={{
                  labels,
                  datasets: [{
                    data: forceData,
                    borderColor: '#00D4FF',
                    backgroundColor: 'rgba(0,212,255,0.06)',
                    fill: true,
                    tension: 0.4,
                    pointBackgroundColor: '#00D4FF',
                    pointRadius: 4,
                    borderWidth: 2,
                  }],
                }}
                options={{ ...CHART_DEFAULTS }}
              />
            </div>
          </div>

          {/* Accuracy trend */}
          <div className="glass-card" style={{ padding: 16 }}>
            <div className="section-label" style={{ marginBottom: 12 }}>CONTACT ACCURACY (%)</div>
            <div style={{ height: 140 }}>
              <Line
                data={{
                  labels,
                  datasets: [{
                    data: accuracyData,
                    borderColor: '#00FF88',
                    backgroundColor: 'rgba(0,255,136,0.06)',
                    fill: true,
                    tension: 0.4,
                    pointBackgroundColor: '#00FF88',
                    pointRadius: 4,
                    borderWidth: 2,
                  }],
                }}
                options={{ ...CHART_DEFAULTS, scales: { ...CHART_DEFAULTS.scales, y: { ...CHART_DEFAULTS.scales.y, min: 0, max: 100 } } }}
              />
            </div>
          </div>

          {/* ACWR */}
          {acwrData.some(v => v > 0) && (
            <div className="glass-card" style={{ padding: 16 }}>
              <div className="section-label" style={{ marginBottom: 4 }}>ACUTE:CHRONIC WORKLOAD RATIO</div>
              <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 12 }}>
                Gabbett 2016 · 0.8–1.3 = optimal · &gt;1.5 = injury risk
              </div>
              <div style={{ height: 140 }}>
                <Bar
                  data={{
                    labels,
                    datasets: [{
                      data: acwrData,
                      backgroundColor: acwrData.map(v =>
                        v > 1.5 ? 'rgba(255,51,102,0.7)' :
                        v > 1.3 ? 'rgba(255,215,0,0.7)' :
                        'rgba(0,255,136,0.7)'
                      ),
                      borderRadius: 4,
                    }],
                  }}
                  options={{
                    ...CHART_DEFAULTS,
                    scales: {
                      ...CHART_DEFAULTS.scales,
                      y: { ...CHART_DEFAULTS.scales.y, min: 0, max: 2.5 },
                    },
                    plugins: {
                      ...CHART_DEFAULTS.plugins,
                      annotation: {},
                    },
                  }}
                />
              </div>
              {/* Zone legend */}
              <div style={{ display: 'flex', gap: 12, marginTop: 10, flexWrap: 'wrap' }}>
                {[
                  { color: '#00FF88', label: 'Optimal (0.8–1.3)' },
                  { color: '#FFD700', label: 'Caution (1.3–1.5)' },
                  { color: '#FF3366', label: 'Risk (>1.5)' },
                ].map(({ color, label }) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <div style={{ width: 8, height: 8, borderRadius: 2, background: color }} />
                    <span style={{ fontSize: 10, color: 'var(--text-dim)' }}>{label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'trends' && trendData.length === 0 && (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-secondary)' }}>
          Complete at least 2 sessions to see trends.
        </div>
      )}
    </div>
  );
}

function MetricMini({ value, label, color }) {
  return (
    <div style={{ flex: 1, textAlign: 'center' }}>
      <div style={{ fontSize: 14, fontWeight: 700, color, fontFamily: 'var(--font-mono)' }}>{value}</div>
      <div style={{ fontSize: 9, color: 'var(--text-dim)', marginTop: 2, letterSpacing: '0.5px' }}>{label}</div>
    </div>
  );
}
