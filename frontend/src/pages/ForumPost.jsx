import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { forumAPI } from '../api';
import toast from 'react-hot-toast';
import { ChevronLeft } from 'lucide-react';

// ── FORUM POST (detail) ───────────────────────────────────────────────────────
// Pushed at /forum/:id (spec §3.2). Hardware back on this route pops to the
// list, same as any other pushed screen — see shell/BackButton.js.
export default function ForumPost() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [replyBody, setReplyBody] = useState('');
  const [replySubmitting, setReplySubmitting] = useState(false);
  const [votingId, setVotingId] = useState(null);
  const lastReply = useRef(null);
  const scrollToNew = useRef(false);
  const newReplyId = useRef(null);

  useEffect(() => {
    // `loading` starts true, and nothing links from one post straight to another, so there is nothing to reset.
    forumAPI.post(id).then(r => { setSelected(r.data.post); setLoading(false); }).catch(() => setLoading(false));
  }, [id]);

  // A new reply is the last one (the API is oldest-first): bring it into view once it has rendered.
  useEffect(() => {
    if (!scrollToNew.current) return;
    scrollToNew.current = false;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const el = (newReplyId.current && document.getElementById('reply-' + newReplyId.current)) || lastReply.current;
    newReplyId.current = null;
    el?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }, [selected]);

  const submitReply = async () => {
    if (replySubmitting || !replyBody.trim()) return;
    setReplySubmitting(true);
    try {
      const rep = await forumAPI.reply(id, { body: replyBody });
      newReplyId.current = rep?.data?.reply?.id || null;
      toast.success('Reply posted!', { id: 'forum-reply' });
      setReplyBody('');
      // reply_count lives on the post, not the reply response — refetch so the
      // header count and the reply list agree instead of showing "0 replies".
      const r = await forumAPI.post(id);
      scrollToNew.current = true;
      setSelected(r.data.post);
    } catch { toast.error('Could not post reply. Please try again.', { id: 'forum-reply' }); }
    setReplySubmitting(false);
  };

  const vote = async (v) => {
    if (votingId) return;
    setVotingId(id);
    try {
      const r = await forumAPI.votePost(id, v);
      setSelected(s => s && ({ ...s, upvotes: r.data.upvotes, downvotes: r.data.downvotes }));
    } catch { toast.error('Could not vote. Please try again.', { id: 'forum-vote' }); }
    setVotingId(null);
  };

  // Back goes to whatever opened the post (the forum list, or a notification). A direct visit has nothing
  // behind it in this app's history, so it falls to the list instead of leaving the app or doing nothing.
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/forum', { replace: true }));
  const backBtn = <button className="btn btn-secondary btn-sm mb-16" onClick={back}><ChevronLeft size={16} /> Back</button>;

  if (loading) return <div className="loading-center"><div className="spinner" /></div>;
  if (!selected) return <div className="page-container">{backBtn}<div className="text-muted">Post not found</div></div>;

  return (
    <div className="page-container">
      {backBtn}
      <div className="card mb-16">
        <div className="flex-between mb-16">
          <div className="bold" style={{ fontSize: 18 }}>{selected.title}</div>
          {selected.exam_category_id && <span className="badge badge-purple">{selected.exam_category_id.toUpperCase()}</span>}
        </div>
        <div style={{ lineHeight: 1.7, marginBottom: 16 }}>{selected.body}</div>
        <div className="flex gap-8 text-muted text-xs">
          <span>👤 {selected.User?.name}</span>
          <span>🕐 {new Date(selected.created_at).toLocaleDateString()}</span>
          <span>💬 {selected.reply_count} replies</span>
        </div>
        <div className="flex gap-8 mt-12">
          <button className="btn btn-secondary btn-sm" onClick={() => vote('up')} disabled={votingId === id}>👍 {selected.upvotes}</button>
          <button className="btn btn-secondary btn-sm" onClick={() => vote('down')} disabled={votingId === id}>👎 {selected.downvotes}</button>
        </div>
      </div>
      {(selected.ForumReplies || []).map((r, i, all) => (
        <div key={r.id} id={'reply-' + r.id} ref={i === all.length - 1 ? lastReply : undefined} className="card mb-8 card-sm" style={{ marginLeft: 24 }}>
          <div style={{ lineHeight: 1.7, fontSize: 14 }}>{r.body}</div>
          <div className="text-muted text-xs mt-8">👤 {r.User?.name} • {new Date(r.created_at).toLocaleDateString()}</div>
        </div>
      ))}
      {user && (
        <div className="card mt-16">
          <div className="bold mb-12">💬 Add Reply</div>
          <textarea className="input" rows={3} placeholder="Your reply..." value={replyBody} onChange={e => setReplyBody(e.target.value)} style={{ resize: 'vertical' }} />
          <button className="btn btn-primary btn-sm mt-8" onClick={submitReply} disabled={replySubmitting || !replyBody.trim()}>
            {replySubmitting ? 'Posting…' : 'Post Reply'}
          </button>
        </div>
      )}
    </div>
  );
}
