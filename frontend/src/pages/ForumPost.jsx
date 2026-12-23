import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { forumAPI } from '../api';
import toast from 'react-hot-toast';
import { ChevronLeft } from 'lucide-react';
import { forumEditError, forumEditChanged, TITLE_MAX, BODY_MAX } from '../lib/forumEdit';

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
  const [editing, setEditing] = useState(null);       // 'post' | reply id
  const [confirming, setConfirming] = useState(null); // 'post' | reply id
  const [draft, setDraft] = useState({ title: '', body: '' });
  const [busy, setBusy] = useState(false);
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
    } catch (e) { toast.error(e.response?.data?.error || 'Could not post reply. Please try again.', { id: 'forum-reply' }); }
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

  // Owner edit / delete. `editing` and `confirming` hold 'post' or a reply id; one at a time, and nothing else is clickable while a request is in flight.
  const startEdit = (key, src) => { if (busy) return; setConfirming(null); setEditing(key); setDraft({ title: src.title || '', body: src.body || '' }); };
  const saveEdit = async () => {
    if (busy || !editing) return;
    const isPost = editing === 'post', err = forumEditError(draft, isPost);
    if (err) { toast.error(err, { id: 'forum-edit' }); return; }
    const orig = isPost ? selected : (selected.ForumReplies || []).find(r => r.id === editing);
    if (!forumEditChanged(draft, orig, isPost)) { setEditing(null); return; }
    setBusy(true);
    try {
      if (isPost) {
        const r = await forumAPI.editPost(id, { title: draft.title.trim(), body: draft.body.trim() });
        setSelected(s => ({ ...s, ...r.data.post, ForumReplies: s.ForumReplies }));   // the PUT answer has no replies: keep ours
      } else {
        const r = await forumAPI.editReply(editing, { body: draft.body.trim() });
        setSelected(s => ({ ...s, ForumReplies: s.ForumReplies.map(x => x.id === editing ? { ...x, ...r.data.reply } : x) }));
      }
      setEditing(null);
      toast.success('Saved', { id: 'forum-edit' });
    } catch (e) { toast.error(e.response?.data?.error || 'Could not save. Please try again.', { id: 'forum-edit' }); }
    setBusy(false);
  };
  const confirmDelete = async () => {
    if (busy || !confirming) return;
    const isPost = confirming === 'post';
    setBusy(true);
    try {
      if (isPost) { await forumAPI.deletePost(id); toast.success('Post deleted', { id: 'forum-edit' }); navigate('/forum', { replace: true }); return; }
      await forumAPI.deleteReply(confirming);
      setSelected(s => ({ ...s, reply_count: Math.max(0, (s.reply_count || 0) - 1), ForumReplies: s.ForumReplies.filter(x => x.id !== confirming) }));
      setConfirming(null);
      toast.success('Reply deleted', { id: 'forum-edit' });
    } catch (e) { toast.error(e.response?.data?.error || 'Could not delete. Please try again.', { id: 'forum-edit' }); setConfirming(null); }
    setBusy(false);
  };
  const tap = { minHeight: 44, minWidth: 44 };   // 44px tap targets
  const editor = (isPost) => (
    <div className="mb-12">
      {isPost && <input className="input mb-8" aria-label="Title" maxLength={TITLE_MAX} value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} disabled={busy} />}
      <textarea className="input" aria-label={isPost ? 'Post body' : 'Reply'} rows={isPost ? 6 : 3} maxLength={BODY_MAX} value={draft.body} onChange={e => setDraft(d => ({ ...d, body: e.target.value }))} disabled={busy} style={{ resize: 'vertical' }} />
      <div className="flex gap-8 mt-8">
        <button className="btn btn-primary btn-sm" style={tap} onClick={saveEdit} disabled={busy || !!forumEditError(draft, isPost)}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="btn btn-secondary btn-sm" style={tap} onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
  const ownerActions = (key, src) => src.is_you && src.status !== 'removed' && src.status !== 'flagged' && editing !== key && (
    confirming === key ? (
      <div className="flex gap-8 mt-8" role="alertdialog" aria-label="Confirm delete" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="text-sm">{key === 'post' ? 'Delete this post? This cannot be undone.' : 'Delete this reply? This cannot be undone.'}</span>
        <button className="btn btn-danger btn-sm" style={tap} onClick={confirmDelete} disabled={busy}>{busy ? 'Deleting…' : 'Delete'}</button>
        <button className="btn btn-secondary btn-sm" style={tap} onClick={() => setConfirming(null)} disabled={busy}>Cancel</button>
      </div>
    ) : (
      <div className="flex gap-8 mt-8">
        {!src.is_pinned && <button className="btn btn-secondary btn-sm" style={tap} onClick={() => startEdit(key, src)} disabled={busy}>Edit</button>}
        <button className="btn btn-secondary btn-sm" style={tap} onClick={() => { if (!busy) { setEditing(null); setConfirming(key); } }} disabled={busy}>Delete</button>
      </div>
    )
  );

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
        {editing === 'post' ? editor(true) : (<>
          <div className="flex-between mb-16">
            <div className="bold" style={{ fontSize: 18 }}>{selected.title}</div>
            {selected.exam_category_id && <span className="badge badge-purple">{selected.exam_category_id.toUpperCase()}</span>}
          </div>
          <div style={{ lineHeight: 1.7, marginBottom: 16, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{selected.body}</div>
        </>)}
        <div className="flex gap-8 text-muted text-xs">
          <span>👤 {selected.User?.name}</span>
          <span>🕐 {new Date(selected.created_at).toLocaleDateString()}</span>
          <span>💬 {selected.reply_count} replies</span>
        </div>
        <div className="flex gap-8 mt-12">
          <button className="btn btn-secondary btn-sm" onClick={() => vote('up')} disabled={votingId === id}>👍 {selected.upvotes}</button>
          <button className="btn btn-secondary btn-sm" onClick={() => vote('down')} disabled={votingId === id}>👎 {selected.downvotes}</button>
        </div>
        {ownerActions('post', selected)}
      </div>
      {(selected.ForumReplies || []).map((r, i, all) => (
        <div key={r.id} id={'reply-' + r.id} ref={i === all.length - 1 ? lastReply : undefined} className="card mb-8 card-sm" style={{ marginLeft: 24 }}>
          {editing === r.id ? editor(false) : <div style={{ lineHeight: 1.7, fontSize: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.body}</div>}
          <div className="text-muted text-xs mt-8">👤 {r.User?.name} • {new Date(r.created_at).toLocaleDateString()}</div>
          {ownerActions(r.id, r)}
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
