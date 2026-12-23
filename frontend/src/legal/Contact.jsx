import { Link } from 'react-router-dom';
import { BUSINESS as B } from './business';
import LegalPage from './LegalPage';
import { Mail, Tel, BusinessRows, GrievanceRows } from './parts';
import { REPLY_TIME } from './facts';

// Shows only the channels that exist. With nothing set yet it says so plainly rather than
// inventing a way to reach us.
export default function Contact() {
  const rows = [
    B.supportEmail && ['Email', <Mail key="e" />],
    B.supportPhone && ['Phone', <Tel key="p" />],
    B.address && ['Address', B.address],
  ].filter(Boolean);
  const hasChannel = !!(B.supportEmail || B.supportPhone);

  return (
    <LegalPage title="Contact Us" updated={false} lead={`Questions about ${B.brand}, a payment, or your account? Here is how to reach ${B.legalName}.`}>
      {hasChannel ? (
        <section className="lg-sec">
          <h2>Get in touch</h2>
          <dl className="lg-kv big">
            {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {B.supportEmail && <p>We reply to emails within {REPLY_TIME}.</p>}
        </section>
      ) : (
        <section className="lg-sec">
          <h2>Get in touch</h2>
          <div className="lg-note warn">Our contact details are being set up and will appear here soon.</div>
        </section>
      )}

      <section className="lg-sec">
        <h2>For a payment or refund query</h2>
        <p>Please include the email address of your account and the Razorpay payment id. See the <Link to="/refund">Refund &amp; Cancellation Policy</Link> for what we can refund.</p>
      </section>

      {(B.grievanceOfficer?.name || B.grievanceOfficer?.email) && (
        <section className="lg-sec">
          <h2>Grievance officer</h2>
          <p>If you have a complaint about how your data or account is handled, write to our grievance officer.</p>
          <GrievanceRows />
        </section>
      )}

      <section className="lg-sec">
        <h2>Business details</h2>
        <BusinessRows />
      </section>
    </LegalPage>
  );
}
