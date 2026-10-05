import ComingSoon from './ComingSoon';
import Payments from './Payments';

// Sections whose backend is specified (docs/admin-portal.md) but not built. One lazy chunk for all three.
export const SystemPage = () => (
  <ComingSoon title="System health, mail, push and AI quota">Needs backend endpoints that do not exist yet. The API and database status is on the dashboard in the meantime.</ComingSoon>
);
export const AuditPage = () => (
  <ComingSoon title="Audit log">Admin writes on money and user data are not recorded yet. This fills in once the audit table and its endpoint ship.</ComingSoon>
);
export const PaymentsPage = () => (
  <>
    <div className="mb-16"><ComingSoon title="Order lookup and refund queue">Look up a Razorpay order and close out a refund here once the backend for it ships. Until then the list below is all there is.</ComingSoon></div>
    <Payments />
  </>
);
