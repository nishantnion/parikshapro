import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { userAPI } from '../api';
import toast from 'react-hot-toast';
import { MULTI_LANGUAGE } from '../config';

// ── PROFILE ───────────────────────────────────────────────────────────────────
export default function Profile() {
  const { user, refreshUser } = useAuth();
  const [form, setForm] = useState({ name: user?.name || '', preferred_language: user?.preferred_language || 'en', target_exams: user?.target_exams || ['jee'] });
  const [badges, setBadges] = useState([]);
  const [referrals, setReferrals] = useState({ referrals: [], total: 0, completed: 0 });

  useEffect(() => {
    userAPI.profile().then(r => { setBadges(r.data.badges || []); }).catch(() => {});
    userAPI.referrals().then(r => setReferrals(r.data)).catch(() => {});
  }, []);

  const save = async () => {
    try {
      await userAPI.updateProfile(form);
      await refreshUser();
      toast.success('Profile updated!');
    } catch { toast.error('Could not save profile. Please try again.'); }
  };

  const BADGE_INFO = { topper: { icon: '🏆', label: 'Topper', desc: '90%+ score' }, consistent: { icon: '🎯', label: 'Consistent', desc: '10+ tests' }, helper: { icon: '🤝', label: 'Helper', desc: '5+ forum posts' }, ambassador: { icon: '👑', label: 'Ambassador', desc: '5+ referrals' }, perfectionist: { icon: '💯', label: 'Perfectionist', desc: '100% score' } };

  return (
    <div className="page-container">
      <div className="mb-24"><div className="page-title">MY PROFILE</div></div>

      <div className="card mb-16">
        <div className="flex gap-16 mb-24">
          <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'linear-gradient(135deg,var(--accent),var(--accent2))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 28, color: '#000' }}>{user?.name?.[0]}</div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{user?.name}</div>
            <div className="text-muted">{user?.email}</div>
            <div className="flex gap-8 mt-8">
              <span className="badge badge-gold">{user?.plan_type?.toUpperCase()}</span>
              <span className="badge badge-green">🔥 {user?.streak || 0} days</span>
              {user?.is_verified && <span className="badge badge-blue">✓ Verified</span>}
            </div>
          </div>
        </div>
        <div className="grid-3 mb-24">
          <div className="stat-card card-sm"><div className="stat-label">Tests Taken</div><div className="stat-val">{user?.total_tests || 0}</div></div>
          <div className="stat-card card-sm"><div className="stat-label">Tests Left</div><div className="stat-val">{user?.tests_remaining || 0}</div></div>
          <div className="stat-card card-sm"><div className="stat-label">Referrals</div><div className="stat-val">{referrals.completed}</div></div>
        </div>
        <div className="divider" />
        <div className="form-group"><label className="label">Full Name</label><input className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
        {MULTI_LANGUAGE && <div className="form-group"><label className="label">Preferred Language</label><select className="input select" value={form.preferred_language} onChange={e => setForm(f => ({ ...f, preferred_language: e.target.value }))}><option value="en">English</option><option value="hi">हिंदी</option></select></div>}
        <button className="btn btn-primary" onClick={save}>Save Changes</button>
      </div>

      {badges.length > 0 && (
        <div className="card mb-16">
          <div className="bold mb-16">🏅 Your Badges</div>
          <div className="flex gap-12 wrap">
            {badges.map((b, i) => {
              const info = BADGE_INFO[b.badge_type] || {};
              return <div key={i} style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 16px', textAlign: 'center' }}><div style={{ fontSize: 24 }}>{info.icon}</div><div className="bold text-sm mt-4">{info.label}</div><div className="text-muted text-xs">{info.desc}</div></div>;
            })}
          </div>
        </div>
      )}

      <div className="card">
        <div className="bold mb-16">🔗 Referral Program</div>
        <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div><div className="text-xs text-muted mb-4">Your Code</div><div className="font-mono bold text-accent" style={{ fontSize: 22 }}>{user?.referral_code}</div></div>
          <button className="btn btn-secondary btn-sm" onClick={() => { navigator.clipboard?.writeText(user?.referral_code || ''); toast.success('Copied!'); }}>Copy</button>
        </div>
        <div className="grid-2 mb-12">
          <div className="stat-card card-sm"><div className="stat-label">Total Referrals</div><div className="stat-val">{referrals.total}</div></div>
          <div className="stat-card card-sm"><div className="stat-label">Completed</div><div className="stat-val">{referrals.completed}</div></div>
        </div>
        <div className="text-muted text-sm">Share your code → you earn 1 free test • friend gets 2 free tests on signup</div>
      </div>
    </div>
  );
}
