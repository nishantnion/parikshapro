import { useState, useEffect } from 'react';
import { adminAPI } from '../../api';
import toast from 'react-hot-toast';

// ── FORUM ADMIN ───────────────────────────────────────────────────────────────
// GET /admin/forum/posts (pinned first, then newest, 50). PUT /admin/forum/posts/:id accepts only { is_pinned: boolean } and/or
// { status: 'active' | 'removed' | 'flagged' }; anything else is a 400. A removed post is never pinned: removing also unpins.
const STATUS_BADGE = { active: 'badge-green', flagged: 'badge-gold', removed: 'badge-red' };
const errMsg = (e) => e.response?.data?.error || (e.response ? 'Something went wrong' : 'Could not reach the server. Check your connection.');

export default function AdminForum() {
  const [posts, setPosts] = useState([]);
  const [state, setState] = useState('loading');   // loading | ready | error
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const [confirming, setConfirming] = useState(null);   // id of the post whose Remove is waiting for a second tap
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    let live = true;
    adminAPI.forumPosts()
      .then(r => { if (live) { setPosts(Array.isArray(r.data.posts) ? r.data.posts : []); setState('ready'); } })
      .catch(e => { if (live) { setError(errMsg(e)); setState('error'); } });
    return () => { live = false; };
  }, [nonce]);

  const moderate = async (id, patch, done) => {
    if (busy) return;
    setBusy(id);
    try {
      await adminAPI.updateForumPost(id, patch);
      toast.success(done);
      setPosts(ps => ps.map(p => p.id === id ? { ...p, ...patch } : p).sort((a, b) => Number(!!b.is_pinned) - Number(!!a.is_pinned) || new Date(b.created_at) - new Date(a.created_at)));   // the server's order: pinned first, then newest
      setConfirming(null);
    } catch (err) { toast.error(errMsg(err)); }
    finally { setBusy(null); }
  };

  if (state === 'loading') return <div className="loading-center" style={{ minHeight: 120 }}><div className="spinner" /></div>;
  if (state === 'error') return <div className="card" role="alert"><div className="bold mb-4">Forum posts unavailable</div><div className="text-muted text-sm">{error}</div><button className="btn btn-secondary btn-sm mt-12" onClick={() => { setState('loading'); setNonce(n => n + 1); }}>Try again</button></div>;
  if (!posts.length) return <div className="card text-muted text-sm" role="status">No forum posts yet.</div>;

  return (
    <div>
      {posts.map(p => (
        <div key={p.id} className="card mb-8 fm-post">
          <div className="fm-main">
            <div className="bold text-sm" style={{ overflowWrap: 'anywhere' }}>{p.is_pinned ? '📌 ' : ''}{p.title}</div>
            <div className="text-muted text-xs mt-4">{p.User?.name} • {new Date(p.created_at).toLocaleDateString('en-IN')} • {p.reply_count} replies • {p.upvotes} upvotes</div>
            <div className="text-muted text-xs mt-4 fm-body">{p.body}</div>
          </div>
          <div className="fm-actions">
            <span className={`badge ${STATUS_BADGE[p.status] || 'badge-gray'}`}>{p.status}</span>
            {confirming === p.id ? (
              <>
                <span className="text-sm">Remove this post?</span>
                <button className="btn btn-danger btn-sm" disabled={busy === p.id} onClick={() => moderate(p.id, { status: 'removed', is_pinned: false }, 'Post removed')}>{busy === p.id ? 'Removing…' : 'Yes, remove'}</button>
                <button className="btn btn-secondary btn-sm" disabled={busy === p.id} onClick={() => setConfirming(null)}>Keep</button>
              </>
            ) : p.status === 'removed' ? (
              <button className="btn btn-secondary btn-sm" disabled={busy === p.id} onClick={() => moderate(p.id, { status: 'active' }, 'Post restored')}>{busy === p.id ? 'Restoring…' : 'Restore'}</button>
            ) : (
              <>
                <button className="btn btn-secondary btn-sm" disabled={busy === p.id} onClick={() => moderate(p.id, { is_pinned: !p.is_pinned }, p.is_pinned ? 'Post unpinned' : 'Post pinned')}>{p.is_pinned ? 'Unpin' : 'Pin'}</button>
                {p.status === 'flagged' && <button className="btn btn-secondary btn-sm" disabled={busy === p.id} onClick={() => moderate(p.id, { status: 'active' }, 'Post marked active')}>Mark active</button>}
                <button className="btn btn-danger btn-sm" onClick={() => setConfirming(p.id)}>Remove</button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
