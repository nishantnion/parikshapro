import { Link } from 'react-router-dom';
import { BUSINESS as B } from './business';
import LegalPage from './LegalPage';
import { FREE_TEST_DAYS } from './facts';
import { PAYMENTS_LIVE } from '../config';

const sections = [
  {
    id: 'who', title: 'Who runs it',
    body: <p>{B.brand} is run by {B.legalName}{B.constitution ? `, a ${B.constitution.toLowerCase()}` : ''}{B.proprietorName ? ` owned by ${B.proprietorName}` : ''}{B.jurisdictionCity ? `, based in ${B.jurisdictionCity}, India` : ''}.</p>,
  },
  {
    id: 'what', title: 'What it is',
    body: (
      <>
        <p>{B.brand} is a practice platform for students preparing for Indian competitive exams. You pick an exam and a difficulty, and it generates a timed mock test with every section of that exam, marked the way that exam marks. After the test you see your score, a section-wise breakdown and an AI analysis of where you lost marks. You can also follow topic roadmaps, read study notes and compare yourself with other {B.brand} students.</p>
        <p>Every account starts with a few free tests{PAYMENTS_LIVE ? `, valid for ${FREE_TEST_DAYS} days from sign-up` : ''}. More tests are available as paid packages: see <Link to="/pricing">Pricing</Link>.</p>
      </>
    ),
  },
  {
    id: 'honest', title: 'What it is not',
    body: (
      <ul>
        <li>The questions are <strong>written by AI</strong> for practice. They can contain errors, so check anything important against your books and official sources.</li>
        <li>{B.brand} is <strong>not affiliated with or endorsed by</strong> the NTA, UPSC, SSC, the Science Olympiad Foundation, or any other exam-conducting body, and the papers are not real past papers.</li>
        <li>It does not promise marks, ranks or selection. It is a way to practise more, and to see your own gaps.</li>
      </ul>
    ),
  },
  {
    id: 'more', title: 'Read more',
    body: (
      <ul>
        <li><Link to="/privacy">Privacy Policy</Link></li>
        <li><Link to="/terms">Terms &amp; Conditions</Link></li>
        <li><Link to="/refund">Refund &amp; Cancellation Policy</Link></li>
        <li><Link to="/contact">Contact Us</Link></li>
      </ul>
    ),
  },
];

export default function About() {
  return <LegalPage title="About Us" updated={false} sections={sections} />;
}
