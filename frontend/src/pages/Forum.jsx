import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { forumAPI } from '../api';
import toast from 'react-hot-toast';
import { EXAM_LABELS } from './shared';

// ── FORUM (list) ──────────────────────────────────────────────────────────────
// The post detail used to be a conditional render inside this component, which
// meant hardware back left the forum entirely instead of returning to the
// list. It is now its own route — see ForumPost.jsx (spec §3.2).
export default function Forum() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', exam_category_id: '', tags: '' });
  const [filter, setFilter] = useState('all');
  const [postSubmitting, setPostSubmitting] = useState(false);

  useEffect(() => { loadPosts(); }, [filter]);

  const loadPosts = () => {
    setLoading(true);
    const params = { limit: 30, sort: 'latest' };
    if (filter !== 'all') params.exam_id = filter;
    forumAPI.posts(params).then(r => { setPosts(r.data.posts); setLoading(false); }).catch(() => setLoading(false));
  };

  const submitPost = async () => {
    if (postSubmitting) return;
    if (!form.title || !form.body) { toast.error('Title and body required', { id: 'forum-post' }); return; }
    setPostSubmitting(true);
    try {
      await forumAPI.createPost({ ...form, tags: form.tags.split(',').map(t => t.trim()).filter(Boolean) });
      toast.success('Post created!', { id: 'forum-post' });
      setCreating(false);
      setForm({ title: '', body: '', exam_category_id: '', tags: '' });
      loadPosts();
    } catch (err) { toast.error(err.response?.data?.error || 'Could not create post. Please try again.', { id: 'forum-post' }); }
    setPostSubmitting(false);
  };

  return (
    <div className="page-container">
      <div className="flex-between mb-24">
        <div><div className="page-title">💬 FORUM</div><div className="page-sub">Ask, discuss, and help fellow aspirants</div></div>
        {user && <button className="btn btn-primary" onClick={() => setCreating(true)}>+ New Post</button>}
      </div>

      {creating && (
        <div className="card mb-16">
          <div className="bold mb-16">📝 New Post</div>
          <div className="form-group"><label className="label">Title</label><input className="input" placeholder="Your question or topic..." value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></div>
          <div className="form-group"><label className="label">Body</label><textarea className="input" rows={4} placeholder="Write your post..." value={form.body} onChange={e => setForm(f => ({ ...f, body: e.target.value }))} style={{ resize: 'vertical' }} /></div>
          <div className="grid-2">
            <div className="form-group"><label className="label">Exam (optional)</label><select className="input select" value={form.exam_category_id} onChange={e => setForm(f => ({ ...f, exam_category_id: e.target.value }))}><option value="">All Exams</option>{Object.entries(EXAM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div className="form-group"><label className="label">Tags (comma-separated)</label><input className="input" placeholder="physics, mechanics, doubt" value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} /></div>
          </div>
          <div className="flex gap-8"><button className="btn btn-primary" onClick={submitPost} disabled={postSubmitting}>{postSubmitting ? 'Posting…' : 'Post'}</button><button className="btn btn-secondary" onClick={() => setCreating(false)} disabled={postSubmitting}>Cancel</button></div>
        </div>
      )}

      <div className="flex gap-8 mb-16 wrap">
        {[['all', 'All'], ...Object.entries(EXAM_LABELS).map(([k, v]) => [k, v])].map(([val, label]) => (
          <button key={val} className={`btn btn-sm ${filter === val ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setFilter(val)}>{label}</button>
        ))}
      </div>

      {loading ? <div className="loading-center"><div className="spinner" /></div> : posts.length === 0 ? (
        <div className="card text-center" style={{ padding: 60 }}>
          <div style={{ fontSize: 48 }}>💬</div>
          <div className="text-muted mt-12">No posts yet. Be the first to ask something.</div>
        </div>
      ) : posts.map(p => (
        <div key={p.id} className="card mb-12 card-hover" onClick={() => navigate(`/forum/${p.id}`)}>
          <div className="flex-between mb-8">
            <div className="bold" style={{ fontSize: 15 }}>{p.is_pinned ? '📌 ' : ''}{p.title}</div>
            {p.exam_category_id && <span className="badge badge-purple">{p.exam_category_id.toUpperCase()}</span>}
          </div>
          <div className="text-muted text-sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.body}</div>
          <div className="flex gap-12 mt-12 text-muted text-xs">
            <span>👤 {p.User?.name}</span>
            <span>🕐 {new Date(p.created_at).toLocaleDateString()}</span>
            <span>💬 {p.reply_count}</span>
            <span>👍 {p.upvotes}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
