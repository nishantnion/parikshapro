import { useEffect } from 'react';
import { siteUrl } from '../seo/pages';

// Sets the tab title and the meta description for one page and puts the previous ones back when it unmounts.
// index.html carries the site-wide defaults, so every other route keeps showing those.
// With `path` (a public route such as '/pricing') it also sets the canonical link and the Open Graph / Twitter title, description and url, the same
// values the build writes into that route's own HTML (src/seo/render.js), so a crawler that runs the page sees what one that does not run it saw.
export default function usePageMeta(title, description, path) {
  useEffect(() => {
    const undo = [];
    const tag = (tagName, key, val, attr, to) => {
      let el = document.head.querySelector(`${tagName}[${key}="${val}"]`);
      const created = !el;
      if (created) { el = document.createElement(tagName); el.setAttribute(key, val); document.head.appendChild(el); }
      const prev = el.getAttribute(attr);
      el.setAttribute(attr, to);
      undo.push(() => (created ? el.remove() : el.setAttribute(attr, prev || '')));
    };
    const prevTitle = document.title;
    document.title = title;
    undo.push(() => { document.title = prevTitle; });
    tag('meta', 'name', 'description', 'content', description);
    if (path) {
      const url = siteUrl(import.meta.env.VITE_SITE_URL) + (path === '/' ? '/' : path);
      tag('link', 'rel', 'canonical', 'href', url);
      tag('meta', 'property', 'og:url', 'content', url);
      tag('meta', 'property', 'og:title', 'content', title);
      tag('meta', 'property', 'og:description', 'content', description);
      tag('meta', 'name', 'twitter:title', 'content', title);
      tag('meta', 'name', 'twitter:description', 'content', description);
    }
    return () => undo.reverse().forEach(f => f());
  }, [title, description, path]);
}
