import { classReadiness } from '../../lib/bankPlan';

// "Student readiness": the answer to "can a student start a paper today?", per class, from the same coverage the Coverage tab
// uses (the server's own check, so it cannot disagree with the Start button). Lives above the tabs so it is the first thing on the page.
export default function BankReadiness({ classes, cov, studentsOn, onBuild }) {
  const rs = classes.map(c => ({ cls: c, ...classReadiness(cov[c]) }));
  const known = rs.filter(r => r.state !== 'loading' && r.state !== 'error' && r.state !== 'notServed');
  const ready = known.filter(r => r.state === 'ready');
  const pending = rs.some(r => r.state === 'loading'), failed = rs.filter(r => r.state === 'error').length;
  const needsWork = known.some(r => r.state !== 'ready' || r.spare === 0);

  return (
    <div className="card mb-16 qb-ready" aria-label="Student readiness">
      <div className="qb-ready-top">
        <div>
          <div className="bold">Student readiness</div>
          <div className="text-muted text-sm" role="status">
            {known.length
              ? (studentsOn === false
                ? <><b>{ready.length} of {known.length}</b> classes have a full bank, but students cannot start any paper: the olympiad is switched off.</>
                : <><b>{ready.length} of {known.length}</b> classes can start a paper right now.</>)
              : pending ? 'Loading coverage…' : 'Coverage could not be loaded. Press Refresh on the Coverage tab.'}
            {known.length > 0 && failed > 0 && ` ${failed} class${failed === 1 ? '' : 'es'} failed to load.`}
          </div>
        </div>
        {onBuild && needsWork && <button className="btn btn-primary btn-sm" onClick={onBuild}>Build what is missing</button>}
      </div>

      {studentsOn === false && (
        <div className="qb-note info mt-8">Students do not see the olympiad: the <code>olympiad_enabled</code> switch is off (or the student list did not load). It is switched with one SQL statement on the database (see docs/olympiad-launch-gate.md); there is no button for it yet. Once it is on, students see exactly what is below.</div>
      )}

      {known.length > 0 && (
        <ul className="qb-miss mt-8">
          {known.map(r => (
            <li key={r.cls}>
              <div className="qb-miss-text">
                <b>Class {r.cls}</b>{' '}
                {r.state === 'ready'
                  ? (r.spare > 0
                    ? <span className="text-muted">ready, with a spare of {r.spare} in the tightest section.</span>
                    : <span className="text-muted">ready, but with <b>no spare</b>: one reported question that gets suspended takes this class offline.</span>)
                  : <span className="text-muted">
                    students see "Class {r.cls} papers are being prepared. Not available yet." Short: {r.short.map(s => `${s.name} by ${s.by} (${s.approved} of ${s.required}${s.draft ? `, ${s.draft} draft${s.draft === 1 ? '' : 's'} waiting` : ''})`).join('; ')}.
                  </span>}
              </div>
              <span className={`qb-status ${r.state === 'ready' ? 'ready' : 'not'}`}>{r.state === 'ready' ? 'Ready' : 'Not ready'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
