import { Link } from 'react-router-dom';
import { BUSINESS as B } from './business';
import LegalPage from './LegalPage';
import { Reach } from './parts';
import { REFUND_WINDOW_DAYS, ACTIVATION_FIX_DAYS, REFUND_PAYOUT, REPLY_TIME } from './facts';

// DRAFT DEFAULTS — the owner must confirm these before they are relied on. The numbers
// (7 days, 3 working days, 5-7 working days) live in facts.js so the Pricing table's short
// "Refund conditions" column always says the same thing as this page.
const sections = [
  {
    id: 'summary', title: 'In short',
    body: (
      <>
        <p>{B.brand} sells digital test packages that are available as soon as payment succeeds. Because of that, a package that has been used is not refundable. We refund in the three cases below and in no others.</p>
        <p>How we tell whether a package has been used: tests you buy go into one balance together with your free tests and any referral bonus tests. A test is used when its paper is generated (when you tap to start it), not when you begin answering. So we look at whether any test has been generated from your account since you paid.</p>
      </>
    ),
  },
  {
    id: 'when', title: 'When we refund',
    body: (
      <ol>
        <li><strong>Paid but not activated.</strong> Your payment was taken but the package did not appear in your account, and we cannot fix it within {ACTIVATION_FIX_DAYS} working days of you telling us.</li>
        <li><strong>Double payment.</strong> You were charged more than once for the same purchase. We refund the extra payment.</li>
        <li><strong>Unused package, within {REFUND_WINDOW_DAYS} days.</strong> You ask within {REFUND_WINDOW_DAYS} days of paying, and no test has been generated from your account since the purchase (your test balance has not dropped since you paid). This also covers a package you bought by mistake.</li>
      </ol>
    ),
  },
  {
    id: 'not', title: 'When we do not refund',
    body: (
      <ul>
        <li>Any case where a test has been generated from your account since the purchase, even one, including a free test. A test counts as used as soon as its paper is generated, even if you did not finish it.</li>
        <li>Requests made more than {REFUND_WINDOW_DAYS} days after purchase, other than cases 1 and 2 above.</li>
        <li>Changing your mind about the exam, or an exam date changing, after a test has been generated.</li>
        <li>Dissatisfaction with an individual AI-generated question. If a question looks wrong, tell us about it (<Reach />) so we can fix it. See the <Link to="/terms">Terms</Link> on AI-generated content.</li>
      </ul>
    ),
  },
  {
    id: 'cancel', title: 'Cancelling a package',
    body: <p>Once a package is active it cannot be cancelled, except in the cases listed under &ldquo;When we refund&rdquo;. There is no auto-renewal: each package is a one-time purchase and nothing is charged again unless you buy again.</p>,
  },
  {
    id: 'how', title: 'How to ask for a refund',
    body: (
      <>
        <p>To request a refund, <Reach />. Please include:</p>
        <ul>
          <li>the email address of your {B.brand} account;</li>
          <li>the Razorpay payment id (it starts with <code>pay_</code> and is in the payment confirmation or receipt you got from Razorpay or your bank or UPI app);</li>
          <li>which of the three cases applies, in a line or two. We check the date of your payment against your test history to confirm it.</li>
        </ul>
        {B.supportEmail && <p>We reply within {REPLY_TIME}.</p>}
      </>
    ),
  },
  {
    id: 'paid', title: 'How and when the money comes back',
    body: (
      <ul>
        <li>Approved refunds go back to the original payment method through Razorpay, in {REFUND_PAYOUT} after we approve them. Your bank can take a few days longer to show it.</li>
        <li>You get back the full amount you paid, including any tax that was added at checkout.</li>
        <li>When we approve a refund, we adjust your test balance and package ourselves. It is not automatic, so the tests you bought may stay on your account until we have done it.</li>
      </ul>
    ),
  },
  {
    id: 'failed', title: 'Failed payments',
    body: (
      <>
        <p>If your bank or UPI app debited you but the payment failed, the money is normally reversed automatically by the bank or payment gateway, usually in {REFUND_PAYOUT}. You do not need to do anything.</p>
        <p>If it has not come back after that time, or the package was not activated, contact us (<Reach />) with your payment id or a screenshot of the debit, and we will help trace it.</p>
      </>
    ),
  },
  {
    id: 'questions', title: 'Questions',
    body: <p>See the <Link to="/pricing">Pricing page</Link> for what each package includes, or the <Link to="/contact">Contact Us page</Link> to reach us.</p>,
  },
];

export default function Refund() {
  return <LegalPage title="Refund & Cancellation Policy" lead={`Short and plain: when ${B.brand} gives money back, and how to ask.`} sections={sections} />;
}
