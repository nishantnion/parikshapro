// Which toasts to drop so the same message is not shown twice within `windowMs`. Pure, so it is testable.
// `seen` is a Map key -> { id, at } kept by the caller between calls.
// react-hot-toast hands out numeric-string ids ("1", "2"...) when the caller gives none; a caller-chosen id ('notif-read') makes a re-raise UPDATE
// the existing toast (and bump createdAt). Those are the library's own dedupe: never removed here. Only auto-id toasts are deduped by message.
const AUTO_ID = /^\d+$/;

export const duplicateIds = (toasts, seen, windowMs = 2000, now = Date.now()) => {
  for (const [k, v] of seen) if (now - v.at > windowMs * 3) seen.delete(k);
  const drop = [];
  for (const t of [...toasts].sort((a, b) => a.createdAt - b.createdAt)) {
    if (typeof t.message !== 'string' || t.type === 'loading' || t.dismissed) continue;
    const key = `${t.type}|${t.message}`;
    const first = seen.get(key);
    if (!AUTO_ID.test(String(t.id))) { if (!first) seen.set(key, { id: t.id, at: t.createdAt }); continue; }
    if (!first || first.id === t.id || t.createdAt - first.at > windowMs) seen.set(key, { id: t.id, at: first && first.id === t.id ? first.at : t.createdAt });
    else drop.push(t.id);
  }
  return drop;
};
