import { Link } from 'react-router-dom';
import { BUSINESS as B } from './business';
import { formatPhone, telHref } from './facts';

// Small pieces the policy pages share. Each one renders nothing (or an honest fallback) when
// the business detail behind it is null — see business.js.

export const Mail = ({ to = B.supportEmail, children }) => (to ? <a href={`mailto:${to}`}>{children || to}</a> : null);
export const Tel = ({ to = B.supportPhone, children }) => (to ? <a href={telHref(to)}>{children || formatPhone(to)}</a> : null);

// "email x or call y" for whichever of the two exists; a pointer to the Contact page when neither does.
export function Reach() {
  const { supportEmail: e, supportPhone: p } = B;
  if (!e && !p) return <>use the details on our <Link to="/contact">Contact Us page</Link></>;
  return (
    <>
      {e && <>email <Mail /></>}{e && p && ' or '}{p && <>call <Tel /></>}
    </>
  );
}

// The "who we are" rows: only the ones that have a value.
export function BusinessRows() {
  const rows = [
    ['Business name', B.legalName],
    ['Constitution', B.constitution],
    ['Proprietor', B.proprietorName],
    ['Registered address', B.address],
  ].filter(([, v]) => v);
  return (
    <dl className="lg-kv">
      {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

export function GrievanceRows() {
  const g = B.grievanceOfficer || {};
  if (!g.name && !g.email) return null;
  return (
    <dl className="lg-kv">
      {g.name && <div><dt>Grievance officer</dt><dd>{g.name}</dd></div>}
      {g.email && <div><dt>Email</dt><dd><Mail to={g.email} /></dd></div>}
    </dl>
  );
}
