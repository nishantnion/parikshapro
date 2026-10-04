import { useCatalogue } from '../lib/catalogue';
import { EXAM_LABELS, examLabel } from '../pages/shared';

// A native <select> over the whole catalogue, one <optgroup> per group. On a phone the
// native sheet is the fastest way through 83 exams and costs no extra code or bundle.
//
// It never renders empty: until the catalogue loads (or if it cannot), it offers the
// original eleven, and whatever `value` is currently set is always an option, so a stored
// exam the list does not know about is shown rather than silently swapped for another.
//
//   all      — adds a leading "All exams" option with value ''
//   className/id/aria-label are passed to the <select>
export default function ExamSelect({ value, onChange, all = false, allLabel = 'All exams', ...rest }) {
  const { competitive, groups } = useCatalogue();
  const known = new Set(competitive.map(e => e.id));

  const byGroup = groups
    .map(g => ({ g, items: competitive.filter(e => e.group === g.id) }))
    .filter(x => x.items.length);
  // An exam with a group the server did not list still gets shown.
  const loose = competitive.filter(e => !groups.some(g => g.id === e.group));

  const opt = (e) => <option key={e.id} value={e.id}>{e.name}</option>;
  return (
    <select value={value} onChange={ev => onChange(ev.target.value)} {...rest}>
      {all && <option value="">{allLabel}</option>}
      {competitive.length === 0
        ? Object.entries(EXAM_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)
        : (
          <>
            {byGroup.map(({ g, items }) => <optgroup key={g.id} label={g.label}>{items.map(opt)}</optgroup>)}
            {loose.length > 0 && <optgroup label="Other">{loose.map(opt)}</optgroup>}
          </>
        )}
      {value && !known.has(value) && !(competitive.length === 0 && Object.prototype.hasOwnProperty.call(EXAM_LABELS, value)) && (
        <option value={value}>{examLabel(value)}</option>
      )}
    </select>
  );
}
