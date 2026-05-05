import React, { useState, useEffect, useRef } from 'react';
import { getSessions, getSessionNote, addConversationTurn, getRecentConversation, getSessionKicks, getAllConversations } from '../db/index.js';
import { chatWithCoach } from '../services/gemini.js';
import { formatDate } from '../utils/metrics.js';

export default function Coach() {
  const [sessions, setSessions] = useState([]);
  const [latest, setLatest] = useState(null);
  const [latestNote, setLatestNote] = useState(null);
  const [latestKicks, setLatestKicks] = useState([]);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [tab, setTab] = useState('notes');
  const [noKey, setNoKey] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    setNoKey(!localStorage.getItem('kixora_gemini_key'));
    getSessions(10).then(async sess => {
      setSessions(sess);
      if (sess.length > 0) {
        setLatest(sess[0]);
        const [note, kicks, history] = await Promise.all([
          getSessionNote(sess[0].id),
          getSessionKicks(sess[0].id),
          getAllConversations(),
        ]);
        setLatestNote(note);
        setLatestKicks(kicks);
        setMessages(history.slice(-30));
      }
    });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, tab]);

  async function send() {
    if (!input.trim() || sending) return;
    const msg = input.trim();
    setInput('');
    setSending(true);
    const userMsg = { role: 'user', content: msg };
    setMessages(p => [...p, userMsg]);
    try {
      const sid = latest?.id || 0;
      await addConversationTurn(sid, 'user', msg);
      const history = await getRecentConversation(sid, 6);
      const reply = await chatWithCoach(msg, latest, history.slice(0, -1), latestKicks);
      await addConversationTurn(sid, 'assistant', reply);
      setMessages(p => [...p, { role: 'assistant', content: reply }]);
    } catch (e) {
      const errText = e.message === 'NO_API_KEY'
        ? '⚠️ Add your Gemini API key in Settings to chat.'
        : `Error: ${e.message}`;
      setMessages(p => [...p, { role: 'assistant', content: errText }]);
      if (e.message === 'NO_API_KEY') setNoKey(true);
    }
    setSending(false);
  }

  const SUGGESTIONS = [
    'Why is my contact quality dropping?',
    'Am I training too hard this week?',
    'What should I focus on next session?',
    'Which kick needs the most work?',
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* Header */}
      <div className="page-header" style={{ flexShrink: 0 }}>
        <h1 className="page-title">Coach AI</h1>
        <span className={`badge ${noKey ? 'badge-red' : 'badge-green'}`}>
          {noKey ? 'No API Key' : '● Gemini Flash'}
        </span>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 8, padding: '0 16px 12px', flexShrink: 0 }}>
        {[['notes', '📋 Notes'], ['chat', '💬 Chat']].map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} style={{
            padding: '7px 18px', borderRadius: 999, border: '1px solid',
            borderColor: tab === t ? 'var(--accent-blue)' : 'var(--border)',
            background: tab === t ? 'rgba(0,212,255,0.12)' : 'transparent',
            color: tab === t ? 'var(--accent-blue)' : 'var(--text-secondary)',
            fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'var(--font-main)',
          }}>{label}</button>
        ))}
      </div>

      {/* ── NOTES TAB ── */}
      {tab === 'notes' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 16px 80px' }}>
          {sessions.length === 0 && (
            <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-secondary)' }}>
              <div style={{ fontSize: 44, marginBottom: 10 }}>🤖</div>
              <p>Complete a training session to get coaching notes.</p>
            </div>
          )}
          {latestNote && (
            <div style={{ marginBottom: 20 }}>
              <div className="section-label" style={{ marginBottom: 8 }}>
                LATEST · {latest && formatDate(latest.date)}
              </div>
              <div className="glass-card glow-blue" style={{ padding: '18px 16px' }}>
                <div style={{ fontSize: 11, color: 'var(--accent-blue)', marginBottom: 10, fontWeight: 600 }}>⚡ AI COACHING ANALYSIS</div>
                <div style={{ fontSize: 14, lineHeight: 1.8, color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                  {latestNote.note}
                </div>
              </div>
            </div>
          )}
          {latest && !latestNote && (
            <div className="glass-card" style={{ padding: 16, textAlign: 'center', color: 'var(--text-dim)', fontSize: 13 }}>
              {noKey ? 'Add Gemini API key in Settings to get coaching notes.' : 'No note generated yet for this session.'}
            </div>
          )}
          {sessions.slice(1).map(s => <PrevNote key={s.id} session={s} />)}
        </div>
      )}

      {/* ── CHAT TAB ── */}
      {tab === 'chat' && (
        <>
          <div style={{ flex: 1, overflowY: 'auto', padding: '0 16px 8px' }}>
            {messages.length === 0 && (
              <div style={{ paddingTop: 8 }}>
                <div className="glass-card" style={{ padding: 14, marginBottom: 12 }}>
                  <div style={{ fontSize: 11, color: 'var(--accent-blue)', fontWeight: 600, marginBottom: 10 }}>💡 TRY ASKING</div>
                  {SUGGESTIONS.map(q => (
                    <button key={q} onClick={() => setInput(q)} style={{
                      display: 'block', width: '100%', textAlign: 'left',
                      background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border)',
                      borderRadius: 8, color: 'var(--text-secondary)', fontSize: 13,
                      padding: '9px 12px', marginBottom: 6, cursor: 'pointer', fontFamily: 'var(--font-main)',
                    }}>"{q}"</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start', marginBottom: 8 }}>
                <div style={{
                  maxWidth: '85%', padding: '11px 14px',
                  borderRadius: m.role === 'user' ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                  background: m.role === 'user' ? 'rgba(0,212,255,0.15)' : 'rgba(255,255,255,0.05)',
                  border: `1px solid ${m.role === 'user' ? 'rgba(0,212,255,0.3)' : 'var(--border)'}`,
                  fontSize: 14, lineHeight: 1.6, whiteSpace: 'pre-wrap',
                }}>
                  {m.role === 'assistant' && <div style={{ fontSize: 10, color: 'var(--accent-blue)', marginBottom: 4, fontWeight: 600 }}>KIXORA COACH</div>}
                  {m.content}
                </div>
              </div>
            ))}
            {sending && (
              <div style={{ display: 'flex', marginBottom: 8 }}>
                <div style={{ padding: '11px 16px', borderRadius: '18px 18px 18px 4px', background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {[0,1,2].map(j => <div key={j} style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-blue)', animation: `bounce 1s ${j*0.15}s infinite ease` }} />)}
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Chat input */}
          <div style={{ padding: '10px 12px', borderTop: '1px solid var(--border)', background: 'var(--bg-base)', flexShrink: 0, display: 'flex', gap: 8 }}>
            <input
              className="input-field"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && send()}
              placeholder={noKey ? 'Add API key in Settings...' : 'Ask your coach...'}
              disabled={noKey || sending}
              style={{ flex: 1 }}
            />
            <button className="btn btn-primary" onClick={send} disabled={!input.trim() || sending || noKey}
              style={{ padding: '10px 16px', flexShrink: 0 }}>
              {sending ? <span className="spinner" /> : '↑'}
            </button>
          </div>
        </>
      )}

      <style>{`
        @keyframes bounce { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-5px)} }
      `}</style>
    </div>
  );
}

function PrevNote({ session }) {
  const [note, setNote] = useState(null);
  useEffect(() => { getSessionNote(session.id).then(setNote); }, [session.id]);
  return (
    <div className="glass-card" style={{ padding: 14, marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>Session #{session.id}</span>
        <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>{formatDate(session.date)}</span>
      </div>
      <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
        {note?.note || <span style={{ color: 'var(--text-dim)' }}>No coaching note.</span>}
      </div>
    </div>
  );
}
