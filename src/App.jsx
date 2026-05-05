import React, { useState, useCallback } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import BottomNav from './components/BottomNav.jsx';
import SplashScreen from './components/SplashScreen.jsx';
import Train from './pages/Train.jsx';
import History from './pages/History.jsx';
import Coach from './pages/Coach.jsx';
import Settings from './pages/Settings.jsx';

export default function App() {
  const navigate = useNavigate();
  const [splashDone, setSplashDone] = useState(false);

  const handleSplashDone = useCallback(() => setSplashDone(true), []);

  function handleSessionComplete(sessionId, note) {
    setTimeout(() => navigate('/coach'), 800);
  }

  return (
    <>
      {/* Splash screen — only shown once on load */}
      {!splashDone && <SplashScreen onDone={handleSplashDone} />}

      <div className="app-shell" style={{ opacity: splashDone ? 1 : 0, transition: 'opacity 0.4s ease' }}>
        {/* Ambient background */}
        <div style={{
          position: 'fixed',
          inset: 0,
          background: `
            radial-gradient(ellipse 80% 40% at 50% 0%, rgba(0,212,255,0.04) 0%, transparent 70%),
            radial-gradient(ellipse 60% 30% at 80% 80%, rgba(255,51,102,0.03) 0%, transparent 60%)
          `,
          pointerEvents: 'none',
          zIndex: 0,
        }} />

        {/* Page content */}
        <div style={{ flex: 1, overflow: 'hidden', position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <Routes>
            <Route path="/" element={<Navigate to="/train" replace />} />
            <Route path="/train" element={<Train onSessionComplete={handleSessionComplete} />} />
            <Route path="/history" element={<History />} />
            <Route path="/coach" element={<div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}><Coach /></div>} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </div>

        <BottomNav />
      </div>
    </>
  );
}
