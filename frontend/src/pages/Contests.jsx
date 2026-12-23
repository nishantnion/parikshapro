import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { contestAPI, paymentAPI } from '../api';
import toast from 'react-hot-toast';
import { IS_NATIVE } from '../config';
import { checkoutOptions } from '../lib/razorpay';

// ── CONTESTS ──────────────────────────────────────────────────────────────────
// Web-only — excluded from the native route table (docs/app-scope-mobile.md §1.2).
export default function Contests() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [contests, setContests] = useState([]);
  const [enabled, setEnabled] = useState(null);   // null until the list answers; false = contests are switched off
  const [loadErr, setLoadErr] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [leaderboard, setLeaderboard] = useState([]);
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState('upcoming');

  useEffect(() => {
    let live = true;
    contestAPI.list().then(r => {
      if (!live) return;
      const list = Array.isArray(r.data.contests) ? r.data.contests : [];
      setContests(list); setEnabled(r.data.contests_enabled !== false); setLoadErr(false);
      if (r.data.contests_enabled !== false && list[0]) contestAPI.leaderboard(list[0].id).then(lr => { if (live) setLeaderboard(lr.data.leaderboard); }).catch(() => {});
    }).catch(() => { if (live) setLoadErr(true); });
    if (user) contestAPI.history().then(r => { if (live) setHistory(r.data.history); }).catch(() => {});
    return () => { live = false; };
  }, [user, nonce]);

  const handleEnroll = async (contest) => {
    if (contest.is_enrolled) return;
    try {
      const orderRes = await paymentAPI.createOrder({ type: 'contest_enrollment', contest_id: contest.id });
      if (orderRes.data.mock_mode) {
        await paymentAPI.mockComplete({ transaction_id: orderRes.data.transaction_id });
        toast.success(`✅ Enrolled in ${contest.title}!`);
        contestAPI.list().then(r => setContests(r.data.contests));
      } else {
        // Real Razorpay
        const options = {
          key: orderRes.data.key_id,
          amount: orderRes.data.amount,
          currency: 'INR',
          name: 'RankDesk',
          description: contest.title,
          order_id: orderRes.data.order_id,
          handler: async (response) => {
            await paymentAPI.verify({ ...response, transaction_id: orderRes.data.transaction_id });
            toast.success('✅ Enrolled!');
            contestAPI.list().then(r => setContests(r.data.contests));
          },
        };
        new window.Razorpay(checkoutOptions(options, IS_NATIVE)).open();
      }
    } catch (err) { toast.error(err.response?.data?.error || 'Could not enroll. Please try again.'); }
  };

  if (loadErr) return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">🏆 CONTESTS</div></div>
      <div className="card" role="alert"><div className="bold mb-4">We could not load contests</div><div className="text-muted text-sm mb-12">Check your connection and try again.</div><button className="btn btn-secondary btn-sm" onClick={() => { setLoadErr(false); setNonce(n => n + 1); }}>Try again</button></div>
    </div>
  );
  if (enabled === null) return <div className="loading-center"><div className="spinner" /></div>;
  if (enabled === false) return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">🏆 CONTESTS</div></div>
      <div className="card text-center" role="status" style={{ padding: 40 }}>
        <div style={{ fontSize: 40 }} aria-hidden="true">🏆</div>
        <div className="bold text-lg mt-8">Contests are not running right now</div>
        <div className="text-muted text-sm mt-8 mb-16">There is nothing to enter at the moment. We will announce it here when contests start. Until then, keep practising with a mock test.</div>
        <button className="btn btn-primary" onClick={() => navigate('/schedule')}>Start a mock test</button>
      </div>
    </div>
  );

  return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">🏆 WEEKLY CONTESTS</div><div className="page-sub">Every Sunday • Live Leaderboard • Win Prizes</div></div>

      <div className="card mb-24" style={{ background: 'var(--blue-soft)', borderColor: 'rgba(37,99,235,0.3)' }}>
        <div className="flex gap-24 wrap">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--accent)' }}>RANKDESK GRAND CONTEST</div>
            <div className="text-muted">Every Sunday 10:00 AM IST • All India Competition</div>
            <div className="flex gap-12 mt-16 wrap">
              {[['🥇 Top 3', '1 Month Pro'], ['🏅 Top 10', '5 Free Tests'], ['⏱ Live Rank', 'Every 60s']].map(([label, val]) => (
                <div key={label} style={{ background: 'rgba(37,99,235,0.08)', border: '1px solid rgba(37,99,235,0.2)', borderRadius: 8, padding: '8px 14px', fontSize: 13 }}>
                  <strong style={{ display: 'block', color: 'var(--accent)' }}>{label}</strong>{val}
                </div>
              ))}
            </div>
          </div>
          <div className="text-center">
            <div style={{ fontSize: 32, fontWeight: 700, color: 'var(--accent)', lineHeight: 1 }}>₹11</div>
            <div className="text-muted text-sm">per entry</div>
          </div>
        </div>
      </div>

      <div className="tabs"><button className={`tab ${tab === 'upcoming' ? 'active' : ''}`} onClick={() => setTab('upcoming')}>📅 Upcoming</button><button className={`tab ${tab === 'leaderboard' ? 'active' : ''}`} onClick={() => setTab('leaderboard')}>📊 Leaderboard</button><button className={`tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>📋 My History</button></div>

      {tab === 'upcoming' && (
        <div>
          {contests.length === 0 && <div className="card text-center" role="status" style={{ padding: 40 }}><div className="bold mb-4">No contests scheduled right now</div><div className="text-muted text-sm">Check back soon. New contests appear here as soon as they are announced.</div></div>}
          {contests.map(c => (
            <div key={c.id} className="card mb-12" style={{ borderColor: c.status === 'live' ? 'var(--red)' : c.status === 'registration_open' ? 'rgba(37,99,235,0.3)' : 'var(--border)' }}>
              <div className="flex-between">
                <div>
                  <div className="flex gap-8 mb-8">
                    <div className="bold">{c.title}</div>
                    {c.status === 'live' && <span className="badge badge-red">🔴 LIVE</span>}
                    {c.status === 'registration_open' && <span className="badge badge-gold">📝 OPEN</span>}
                    {c.status === 'upcoming' && <span className="badge badge-gray">⏳ Soon</span>}
                  </div>
                  <div className="text-muted text-sm">{new Date(c.scheduled_at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} • {new Date(c.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} IST</div>
                  <div className="flex gap-8 mt-8">
                    <span className="badge badge-purple">{c.exam_category_id?.toUpperCase()}</span>
                    <span className="text-muted text-xs">{c.participant_count} enrolled</span>
                  </div>
                </div>
                <div className="text-center">
                  <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--accent)' }}>₹{c.enrollment_fee}</div>
                  {c.is_enrolled ? <span className="badge badge-green">✅ Enrolled</span> : (
                    <button className="btn btn-primary btn-sm" onClick={() => handleEnroll(c)} disabled={c.status === 'completed'}>
                      {c.status === 'completed' ? 'Ended' : `Enroll ₹${c.enrollment_fee}`}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'leaderboard' && (
        <div className="card">
          <div className="bold mb-16">Live Leaderboard — Latest Contest</div>
          {leaderboard.length === 0 ? <div className="text-muted text-center" style={{ padding: 32 }}>No results yet</div> : leaderboard.slice(0, 20).map((l, i) => (
            <div key={i} className="flex gap-12" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div style={{ width: 32, height: 32, borderRadius: '50%', background: i < 3 ? 'rgba(37,99,235,0.15)' : 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 14, color: i < 3 ? 'var(--accent)' : 'var(--muted)', flexShrink: 0 }}>
                {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}
              </div>
              <div style={{ flex: 1 }}><div className="bold text-sm">{l.name}</div></div>
              <div className="text-accent bold" style={{ fontSize: 18, fontWeight: 700 }}>{l.score}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'history' && (
        <div>
          {history.length === 0 ? <div className="card text-center" style={{ padding: 40 }}><div className="text-muted">No contest history yet</div></div> : history.map(h => (
            <div key={h.id} className="card mb-12 flex-between">
              <div><div className="bold text-sm">{h.Contest?.title}</div><div className="text-muted text-xs mt-4">{h.Contest?.scheduled_at ? new Date(h.Contest.scheduled_at).toLocaleDateString('en-IN') : ''}</div></div>
              <div className="text-center">{h.rank ? <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>#{h.rank}</div> : <span className="badge badge-gray">Pending</span>}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
