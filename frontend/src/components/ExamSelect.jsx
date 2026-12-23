import { useCatalogue } from '../lib/catalogue';
import { EXAM_LABELS, examLabel } from '../pages/shared';

// A native <select> over the whole catalogue, one <optgroup> per group. On a phone the
// native sheet is the fastest way through 83 exams and costs no extra code or bundle.
// Competitive exams only: a School Olympiad is picked on the Create screen, where its
// class and level live, and has no place in a target-exam, notes or rankings list.
//
// It never renders empty: until the catalogue loads (or if it cannot), it offers the
// original eleven, and whatever `value` is currently set is always an option, so a stored
// exam the list does not know about is shown rather than silently swapped for another.
//
//   all     adds a leading "All exams" option with value ''
//   pinned  ids listed first under "Your exams" (and so not repeated in their own group)
//   other props (id, className, aria-label...) go to the <select>
export default function ExamSelect({ value, onChange, all = false, allLabel = 'All exams', pinned = [], ...rest }) {
  const { competitive, groups } = useCatalogue();
  const loaded = competitive.length > 0;
  const known = new Set(competitive.map(e => e.id));
  const pins = pinned.filter((id, i) => known.has(id) && pinned.indexOf(id) === i).map(id => competitive.find(e => e.id === id));
  const pinSet = new Set(pins.map(e => e.id));

  const byGroup = groups
    .map(g => ({ g, items: competitive.filter(e => e.group === g.id && !pinSet.has(e.id)) }))
    .filter(x => x.items.length);
  // An exam whose group the server did not list is still shown.
  const loose = competitive.filter(e => !groups.some(g => g.id === e.group) && !pinSet.has(e.id));

  const opt = (e) => <option key={e.id} value={e.id}>{e.name}</option>;
  const legacy = Object.prototype.hasOwnProperty.call(EXAM_LABELS, value);
  return (
    <select value={value} onChange={ev => onChange(ev.target.value)} {...rest}>
      {all && <option value="">{allLabel}</option>}
      {!loaded
        ? Object.entries(EXAM_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)
        : (
          <>
            {pins.length > 0 && <optgroup label="Your exams">{pins.map(opt)}</optgroup>}
            {byGroup.map(({ g, items }) => <optgroup key={g.id} label={g.label}>{items.map(opt)}</optgroup>)}
            {loose.length > 0 && <optgroup label="Other">{loose.map(opt)}</optgroup>}
          </>
        )}
      {value && !known.has(value) && !(!loaded && legacy) && <option value={value}>{examLabel(value)}</option>}
    </select>
  );
}
