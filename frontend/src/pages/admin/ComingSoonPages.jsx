import ComingSoon from './ComingSoon';
import Payments from './Payments';

// Sections whose backend is specified (docs/admin-portal.md) but not built.
export const PaymentsPage = () => (
  <>
    <div className="mb-16"><ComingSoon title="Order lookup and refund queue">Look up a Razorpay order and close out a refund here once the backend for it ships. Until then the list below is all there is.</ComingSoon></div>
    <Payments />
  </>
);
