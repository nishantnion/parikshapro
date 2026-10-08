import { useState, useEffect, useMemo, useRef } from 'react';
import { X, Check, Search, SearchX } from 'lucide-react';
import { markingLine, matchesQuery } from '../lib/catalogue';
import { examBadgeStyle, examInitials } from '../pages/shared';

// The exam picker as a bottom sheet. 83 exams do not fit a card grid on a phone, so:
//  * a search box that looks across every group (name or id, any word order),
//  * a horizontal row of group chips to jump straight to one group,
//  * a short "For you" block on top (the student's own exam, and the last one used),
//  * group headings over the list, and the School Olympiads last — only when the server
//    sent any, which it does only while the olympiad flag is on.
//
// Nothing here knows an exam id. Names, groups, sizes and marking all come off the
// catalogue entries, so an exam the server adds tomorrow just appears.

const OLY = 'olympiad';

// The line under an exam name. For a competitive exam it describes the real exam
// (the paper a student will really get: the exam's own size, or the server's PAPER_QUESTIONS_CAP if it sets one).
const subLine = (e) => (e.family === 'olympiad'
  ? `Classes ${e.classes[0]}–${e.classes[e.classes.length - 1]}${(e.variants || []).length > 1 ? ` · ${e.variants.map(v => v.label).join(' / ')}` : ''}`
  : [Number.isFinite(e.paper_questions) ? `${e.paper_questions} Q` : null, Number.isFinite(e.paper_duration_minutes) ? `${e.paper_duration_minutes} min` : null, markingLine(e)].filter(Boolean).join(' · '));   // the paper's size and time come only from a live /exams/categories response

function Row({ e, tag, selected, onPick }) {
  return (
    <button type="button" className="ct-sheet-row" aria-current={selected ? 'true' : undefined} onClick={() => onPick(e.id)}>
      <span className="ct-exam-badge" style={examBadgeStyle(e.id)}>{examInitials(e.name)}</span>
      <span className="ct-exam-main">
        <span className="ct-exam-name">{e.name}</span>
        <span className="ct-exam-sub wrap">{subLine(e)}</span>
      </span>
      {tag && <span className="ct-row-tag">{tag}</span>}
      {selected && <Check size={20} className="ct-sheet-tick" aria-label="Selected" />}
    </button>
  );
}

// pinned: [{ id, tag }] in display order.   olympiadNote: shown under the olympiad heading.
export default function ExamSheet({ catalogue, selectedId, pinned, olympiadNote, onPick, onClose }) {
  const [q, setQ] = useState('');
  const [picked, setGroup] = useState('all');
  const { competitive, olympiad, groups } = catalogue;
  // A chip that has since vanished (the olympiad flag went off while this was open) means All.
  const group = picked === OLY ? (olympiad.length ? OLY : 'all') : (picked === 'all' || groups.some(g => g.id === picked) ? picked : 'all');

  const sheetRef = useRef(null);

  // Focus goes into the sheet when it opens and back to what opened it when it closes. The search box
  // itself is focused only with a mouse or keyboard: on a phone that would raise the keyboard over the
  // list before anyone has asked to type.
  useEffect(() => {
    const opener = document.activeElement;
    const fine = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
    const input = sheetRef.current && sheetRef.current.querySelector('input[type="search"]');
    if (fine && input) input.focus(); else if (sheetRef.current) sheetRef.current.focus();
    return () => { if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus(); };
  }, []);

  // Escape clears the search first; a second Escape closes. Tab wraps inside the sheet.
  useEffect(() => {
    const onKey = (ev) => {
      if (ev.key === 'Escape') { if (q) setQ(''); else onClose(); return; }
      if (ev.key !== 'Tab' || !sheetRef.current) return;
      const items = [...sheetRef.current.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled && el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1], at = document.activeElement;
      if (ev.shiftKey && (at === first || at === sheetRef.current)) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && at === last) { ev.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, q]);

  const query = q.trim();
  const searching = query.length > 0;

  const sections = useMemo(() => {
    const out = groups
      .map(g => ({ id: g.id, label: g.label, items: competitive.filter(e => e.group === g.id) }))
      // An exam whose group the server did not list is still shown, under "Other".
      .concat([{ id: 'other', label: 'Other', items: competitive.filter(e => !groups.some(g => g.id === e.group)) }]);
    if (olympiad.length) out.push({ id: OLY, label: 'School Olympiads', items: olympiad, note: olympiadNote });
    return out
      .map(s => ({ ...s, items: searching ? s.items.filter(e => matchesQuery(e, query)) : s.items }))
      .filter(s => s.items.length && (searching || group === 'all' || group === s.id));
  }, [groups, competitive, olympiad, olympiadNote, query, searching, group]);

  const byId = (id) => competitive.find(e => e.id === id) || olympiad.find(e => e.id === id);
  const pins = (searching || group !== 'all') ? [] : (pinned || []).map(p => ({ ...p, e: byId(p.id) })).filter(p => p.e);
  const total = competitive.length;
  const chips = [{ id: 'all', label: 'All' }, ...groups.filter(g => competitive.some(e => e.group === g.id)), ...(olympiad.length ? [{ id: OLY, label: 'School Olympiads' }] : [])];

  return (
    <div className="ct-sheet-scrim" role="dialog" aria-modal="true" aria-label="Choose an exam" onClick={onClose}>
      <div className="ct-sheet tall" ref={sheetRef} tabIndex={-1} onClick={e => e.stopPropagation()}>
        <div className="ct-sheet-head">
          <div className="ct-sheet-title">Choose an exam</div>
          <button type="button" className="ct-sheet-close" aria-label="Close" onClick={onClose}><X size={22} /></button>
        </div>

        <div className="ct-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search" value={q} onChange={e => setQ(e.target.value)} enterKeyHint="search"
            placeholder={total ? `Search ${total} exams` : 'Search exams'} aria-label="Search exams"
            autoComplete="off" autoCorrect="off" spellCheck={false}
          />
          {searching && <button type="button" className="ct-search-clear" aria-label="Clear search" onClick={() => setQ('')}><X size={18} /></button>}
        </div>

        {!searching && chips.length > 2 && (
          <div className="ct-gchips" role="group" aria-label="Exam groups">
            {chips.map(c => (
              <button key={c.id} type="button" className="ct-gchip" aria-pressed={group === c.id} onClick={() => setGroup(c.id)}>{c.label}</button>
            ))}
          </div>
        )}

        <div className="ct-sheet-list">
          {!searching && group === 'all' && total > 0 && <div className="ct-sheet-note">Question counts and times are for the full exam.</div>}

          {pins.length > 0 && (
            <section aria-label="For you">
              <h3 className="ct-grp">For you</h3>
              {pins.map(p => <Row key={'pin-' + p.id} e={p.e} tag={p.tag} selected={p.id === selectedId} onPick={onPick} />)}
            </section>
          )}

          {sections.map(s => (
            <section key={s.id} aria-label={s.label}>
              <h3 className="ct-grp">{s.label}</h3>
              {s.note && <div className="ct-grp-note">{s.note}</div>}
              {s.items.map(e => <Row key={e.id} e={e} selected={e.id === selectedId} onPick={onPick} />)}
            </section>
          ))}

          {sections.length === 0 && (
            <div className="ct-empty">
              <SearchX size={28} aria-hidden="true" />
              <div className="ct-empty-title">No exam matches &ldquo;{query}&rdquo;</div>
              <div className="ct-empty-sub">Try the short name, like SSC CGL or NEET.</div>
              <button type="button" className="cs-btn cs-btn-ghost" onClick={() => setQ('')}>Clear search</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
