import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const NAV_ITEMS = [
  { path: '/train', icon: TrainIcon, label: 'Train' },
  { path: '/history', icon: HistoryIcon, label: 'History' },
  { path: '/coach', icon: CoachIcon, label: 'Coach AI' },
  { path: '/settings', icon: SettingsIcon, label: 'Settings' },
];

function TrainIcon({ active }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <path d="M12 2L3 7v10l9 5 9-5V7L12 2z"
        stroke={active ? '#00D4FF' : '#4A5568'} strokeWidth="1.5" fill="none"/>
      <circle cx="12" cy="12" r="3" fill={active ? '#00D4FF' : '#4A5568'}/>
    </svg>
  );
}

function HistoryIcon({ active }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <path d="M3 3v18h18" stroke={active ? '#00D4FF' : '#4A5568'} strokeWidth="1.5" strokeLinecap="round"/>
      <path d="M7 17l4-5 4 3 4-6" stroke={active ? '#00D4FF' : '#4A5568'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function CoachIcon({ active }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="8" r="4" stroke={active ? '#00D4FF' : '#4A5568'} strokeWidth="1.5"/>
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" stroke={active ? '#00D4FF' : '#4A5568'} strokeWidth="1.5" strokeLinecap="round"/>
      <path d="M18 3l1.5 1.5M19.5 3L18 4.5" stroke={active ? '#FF3366' : '#4A5568'} strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );
}

function SettingsIcon({ active }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="3" stroke={active ? '#00D4FF' : '#4A5568'} strokeWidth="1.5"/>
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
        stroke={active ? '#00D4FF' : '#4A5568'} strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );
}

export default function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <nav style={{
      position: 'sticky',
      bottom: 0,
      left: 0,
      right: 0,
      height: 'var(--nav-height)',
      background: 'rgba(8,11,20,0.95)',
      borderTop: '1px solid var(--border)',
      backdropFilter: 'blur(20px)',
      WebkitBackdropFilter: 'blur(20px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-around',
      paddingBottom: 'var(--safe-bottom)',
      flexShrink: 0,
      zIndex: 100,
    }}>
      {NAV_ITEMS.map(({ path, icon: Icon, label }) => {
        const active = location.pathname === path || (path === '/train' && location.pathname === '/');
        return (
          <button
            key={path}
            onClick={() => navigate(path)}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '8px 16px',
              borderRadius: 'var(--radius-md)',
              transition: 'all 0.2s',
              WebkitTapHighlightColor: 'transparent',
              position: 'relative',
            }}
          >
            {active && (
              <span style={{
                position: 'absolute',
                top: 0,
                left: '50%',
                transform: 'translateX(-50%)',
                width: '28px',
                height: '2px',
                background: 'var(--accent-blue)',
                borderRadius: '0 0 2px 2px',
                boxShadow: '0 0 8px var(--accent-blue)',
              }} />
            )}
            <Icon active={active} />
            <span style={{
              fontSize: 10,
              fontWeight: active ? 600 : 400,
              color: active ? 'var(--accent-blue)' : 'var(--text-dim)',
              letterSpacing: '0.3px',
              transition: 'color 0.2s',
            }}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
