import { useEffect } from 'react';

// Sets the tab title and the meta description for one page and puts the previous ones back when it unmounts.
// index.html carries the site-wide defaults, so every other route keeps showing those.
export default function usePageMeta(title, description) {
  useEffect(() => {
    const prevTitle = document.title;
    let tag = document.querySelector('meta[name="description"]');
    const created = !tag;
    if (created) { tag = document.createElement('meta'); tag.setAttribute('name', 'description'); document.head.appendChild(tag); }
    const prevDesc = tag.getAttribute('content');
    document.title = title;
    tag.setAttribute('content', description);
    return () => { document.title = prevTitle; if (created) tag.remove(); else tag.setAttribute('content', prevDesc || ''); };
  }, [title, description]);
}
