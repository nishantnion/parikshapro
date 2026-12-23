// Honest empty state for an admin section whose backend does not exist yet (docs/admin-portal.md §7).
// No fake rows, no zeros: it says what is coming and stops.
export default function ComingSoon({ title, children }) {
  return (
    <div className="card adm-soon-card">
      <span className="badge badge-gray">Coming soon</span>
      <div className="bold mt-8">{title}</div>
      <p>{children}</p>
    </div>
  );
}
