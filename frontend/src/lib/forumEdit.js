// Client-side checks for editing a forum post or reply. The limits mirror the server (backend/routes/misc.js: fTitle / fBody);
// the server stays the authority, this only saves a round trip and gives a readable message.
export const TITLE_MAX = 300;
export const BODY_MAX = 10000;

// Returns an error message, or null when `draft` ({ title?, body }) can be sent. `withTitle` is true for a post, false for a reply.
export function forumEditError(draft, withTitle) {
  if (withTitle) {
    const t = String(draft?.title ?? '').trim();
    if (!t) return 'Title is required';
    if (t.length > TITLE_MAX) return `Title must be at most ${TITLE_MAX} characters`;
  }
  const b = String(draft?.body ?? '').trim();
  if (!b) return 'Body is required';
  if (b.length > BODY_MAX) return `Body must be at most ${BODY_MAX} characters`;
  return null;
}

// True when saving would change something (trimmed, as the server stores it).
export const forumEditChanged = (draft, orig, withTitle) =>
  String(draft?.body ?? '').trim() !== String(orig?.body ?? '').trim() ||
  (withTitle && String(draft?.title ?? '').trim() !== String(orig?.title ?? '').trim());
