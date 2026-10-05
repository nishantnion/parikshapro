import { useState, useEffect } from 'react';
import { adminAPI } from '../../api';
import toast from 'react-hot-toast';

// ── FORUM ADMIN ───────────────────────────────────────────────────────────────
export default function AdminForum() {
  const [posts, setPosts] = useState([]);

  useEffect(() => {
    adminAPI.forumPosts().then(r => setPosts(r.data.posts)).catch(() => {});
  }, []);

  // The server accepts only { is_pinned: boolean } and/or { status: 'active' | 'removed' | 'flagged' }; anything else is a 400.
  const moderate = async (id, action) => {
    const patch = action === 'remove' ? { status: 'removed' } : { is_pinned: action === 'pin' };
    try {
      await adminAPI.updateForumPost(id, patch);
      toast.success(`Post ${action === 'remove' ? 'removed' : action === 'pin' ? 'pinned' : 'unpinned'}`);
      setPosts(ps => ps.map(p => p.id === id ? { ...p, ...patch } : p));
    } catch (err) { toast.error(err.response?.data?.error || 'Failed'); }
  };

  return (
    <div>
      <div className="bold mb-16">Forum Moderation</div>
      {posts.map(p => (
        <div key={p.id} className="card mb-8">
          <div className="flex-between">
            <div style={{ flex: 1 }}>
              <div className="bold text-sm">{p.is_pinned ? '📌 ' : ''}{p.title}</div>
              <div className="text-muted text-xs mt-4">{p.User?.name} • {new Date(p.created_at).toLocaleDateString()} • {p.reply_count} replies • {p.upvotes} upvotes</div>
              <div className="text-muted text-xs mt-4" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 500 }}>{p.body}</div>
            </div>
            <div className="flex gap-8">
              <span className={`badge ${p.status === 'active' ? 'badge-green' : 'badge-red'}`}>{p.status}</span>
              <button className="btn btn-secondary btn-sm" onClick={() => moderate(p.id, p.is_pinned ? 'unpin' : 'pin')}>{p.is_pinned ? 'Unpin' : 'Pin'}</button>
              {p.status !== 'removed' && <button className="btn btn-danger btn-sm" onClick={() => moderate(p.id, 'remove')}>Remove</button>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
