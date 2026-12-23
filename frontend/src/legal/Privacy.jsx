import { Link } from 'react-router-dom';
import { BUSINESS as B } from './business';
import LegalPage from './LegalPage';
import { Reach, BusinessRows, GrievanceRows } from './parts';

// Every statement here was written from the code, not from a template. When the code changes
// (a new SDK, a new field collected, a new provider), this page has to change with it, and
// business.js effectiveDate moves. What each claim rests on:
//   collected data      backend/models/index.js (User, ScheduledExam, ExamAttempt, Transaction, DeviceToken, Forum*)
//   what goes to the AI  backend/utils/ai.js prompts + routes/exams.js (analyze), routes/misc.js (tutor)
//   rankings            backend/routes/rankings.js (maskName, rank_hidden)
//   providers           DEPLOYMENT.md, backend/utils/email.js, utils/push.js, payments.js
//   deletion            Profile "Delete my account" ships in its own backend+frontend PR; if that PR is
//                       not merged yet, this page promises a button that does not exist: check before release
//   mentor requests     backend/routes/mentors.js (message 10-500 chars; admin list shows name + email)
//   question reports    backend/routes/olympiad.js (reason + note up to 500 chars), olympiad papers only
//   tutor               backend/routes/misc.js (messages.slice(-10)) + utils/ai.js chatWithTutor (userContext: plan, total_tests only, per fix/privacy-forum-names-tutor-context)
const sections = [
  {
    id: 'who', title: 'Who we are',
    body: (
      <>
        <p>{B.brand} is an exam-practice service run by {B.legalName}{B.constitution ? `, a ${B.constitution.toLowerCase()}` : ''}. {B.legalName} is the data controller for the information described here: it decides what is collected and why.</p>
        <BusinessRows />
      </>
    ),
  },
  {
    id: 'collect', title: 'What we collect',
    body: (
      <>
        <p>We collect only what the service needs to work.</p>
        <h3>When you sign up</h3>
        <ul>
          <li>Your name and email address.</li>
          <li>A password. We store only a one-way hash of it, never the password itself.</li>
          <li>The exams you want to prepare for, and your preferred language.</li>
          <li>A referral code, if you were referred, so the referral bonus can be credited.</li>
        </ul>
        <h3>Optional, in your profile</h3>
        <ul>
          <li>Your state, used only for state-wise rankings.</li>
          <li>Whether you want to be hidden from leaderboards.</li>
        </ul>
        <h3>As you use the app</h3>
        <ul>
          <li>The papers you generate and take, every answer you give, your score, time taken, and the topics you got right or wrong.</li>
          <li>If you take an olympiad practice paper, the class (6 to 10) you choose.</li>
          <li>Forum posts and replies you write, and the notifications we send you.</li>
          <li>If the mentor feature is available, a mentor request: the message you write (10 to 500 characters), together with your name and email address. The founder reads it and answers; any introduction to a third-party mentor is arranged by the founder outside the app. Write only what you are happy for the founder and a mentor to read.</li>
          <li>If you report a question on an olympiad practice paper: the reason you choose and an optional note of up to 500 characters, linked to that question and your attempt.</li>
          <li>If contests are available, your contest enrolment and result.</li>
          <li>Study notes or tutor questions you request. Tutor chat messages are sent to an AI service to get a reply (see below) and we do not keep a copy of the conversation.</li>
        </ul>
        <h3>On your phone</h3>
        <ul>
          <li>In the Android app, a push-notification token for your device (and the platform it is on), so we can send you reminders and tell you when a paper is ready or your result is ready.</li>
          <li>Sign-in tokens and a few settings (for example, whether you have seen the intro) are stored in your browser or app storage. We do not add advertising or analytics trackers of our own. Razorpay&rsquo;s checkout and Google Fonts are loaded from their servers (see below).</li>
        </ul>
        <h3>If you pay</h3>
        <ul>
          <li>The package, amount, tax (GST) if any, receipt number, status, and Razorpay order and payment ids.</li>
          <li>We do <strong>not</strong> receive or store your card, UPI or bank details. They go to Razorpay.</li>
          <li>We do not ask for your phone number. Razorpay may ask for one at checkout, which Razorpay handles.</li>
        </ul>
        <h3>Technical logs</h3>
        <p>Our servers keep standard request logs (time, address requested, IP address and browser or device type) for security and debugging.</p>
      </>
    ),
  },
  {
    id: 'use', title: 'How we use it',
    body: (
      <ul>
        <li>To create your account, verify your email and sign you in.</li>
        <li>To generate practice papers, score them, show your analysis and track your progress.</li>
        <li>To work out rankings among {B.brand} students.</li>
        <li>To send in-app and push notifications about your account, results and reminders, and emails for verification codes, password resets, account notices (account deleted, Google sign-in linked) and payment receipts.</li>
        <li>To take payment, activate your package and send you a payment receipt.</li>
        <li>To keep the service secure, stop abuse, enforce usage limits and fix faults.</li>
      </ul>
    ),
  },
  {
    id: 'ai', title: 'What goes to AI providers',
    body: (
      <>
        <p>Papers, analysis, study notes and tutor replies are written by AI models: Google Gemini first, and Anthropic Claude as a backup if Gemini fails. This is exactly what we send them:</p>
        <ul>
          <li><strong>To generate a paper:</strong> the exam name, section, difficulty, marking scheme and language, and, if you have taken tests before, the names of up to five topics you got wrong recently. No name, email or account detail.</li>
          <li><strong>For the AI analysis of a test:</strong> the exam name, how many answers were correct, wrong and skipped, and the topic names you got right and wrong. No name or email.</li>
          <li><strong>For study notes:</strong> the topic and the exam name.</li>
          <li><strong>For the AI tutor:</strong> up to the last 10 messages of the conversation, including the AI&rsquo;s own earlier replies, the exam you are preparing for, your plan type and the number of tests you have started. Your name is not sent. Please do not type personal details such as phone numbers or addresses into the tutor.</li>
          <li><strong>To translate a paper to Hindi (when enabled):</strong> the question text.</li>
        </ul>
        <p>This text is processed by Google (Gemini) and Anthropic (Claude), and it may be reviewed by them under their own terms and privacy policies. Your name and email address are not sent to them (what you type into the tutor is sent, so keep it free of personal details). We do not use your data to advertise, and we do not sell it.</p>
      </>
    ),
  },
  {
    id: 'rank', title: 'Rankings and what others can see',
    body: (
      <ul>
        <li>On leaderboards your name is shortened to a first name and the initial of your last name, for example &ldquo;Asha K.&rdquo;.</li>
        <li>You can switch &ldquo;Hide me from leaderboards&rdquo; on in Profile, under Rankings. You still see your own rank; other students never see you in a list.</li>
        <li>If you post in the community forum, your name is shown the same way (first name and the initial of your last name), to signed-in users only. No profile picture is shown. Do not post anything you would not want other students to read.</li>
        <li>If you refer a friend, you can see the name of the friend who joined through your code.</li>
      </ul>
    ),
  },
  {
    id: 'share', title: 'Who else handles your data',
    body: (
      <>
        <p>We use these services to run {B.brand}. Each one only receives what it needs for its job.</p>
        <ul>
          <li><strong>Razorpay</strong>: takes payments. Our web pages also load Razorpay&rsquo;s checkout script.</li>
          <li><strong>Google (Gemini)</strong> and <strong>Anthropic (Claude)</strong>: AI text generation, as described above.</li>
          <li><strong>Google (Firebase Cloud Messaging)</strong>: delivers push notifications to the Android app.</li>
          <li><strong>An email service over SMTP (currently Gmail)</strong>: sends verification codes, password resets, account notices and payment receipts to your email address.</li>
          <li><strong>Vercel</strong>: serves the website and app screens.</li>
          <li><strong>Northflank</strong>: runs our server, and <strong>TiDB Cloud</strong>: stores the database. The database is in the Singapore region and the server is in Asia, so your data is stored outside India.</li>
          <li><strong>Google Fonts</strong>: the text typeface is loaded from Google, which sees your IP address when it is fetched.</li>
        </ul>
        <p>We may also disclose information if the law requires it, or to protect our users and service from fraud or abuse.</p>
      </>
    ),
  },
  {
    id: 'keep', title: 'How long we keep it, and deleting your account',
    body: (
      <>
        <p>We keep your account and test history for as long as your account exists, so your results, analysis and rankings keep working. Payment records are kept as long as we need them for accounting, tax and dispute purposes.</p>
        <p><strong>Deleting your account.</strong> Use <em>Delete my account</em> in Profile (your password is required). If you cannot log in, <Reach /> and say that you want your account deleted. If you email, write from the address you registered with; we may ask you to confirm details of the account first. Payment records we must keep for accounting and tax are retained after deletion, without the details that identify you where we can remove them.</p>
        <p>You can change your name, target exam and ranking settings yourself in Profile. For anything else you want corrected, contact us the same way.</p>
      </>
    ),
  },
  {
    id: 'children', title: 'Students under 18',
    body: (
      <>
        <p>Many {B.brand} students are in school, and the olympiad papers are meant for classes 6 to 10. If you are under 18, please use {B.brand} with the knowledge of a parent or guardian.</p>
        <p>A parent or guardian can ask us to see or correct a child&rsquo;s account, and can ask us to delete it at any time, by contacting us (<Reach />). Hide yourself from leaderboards in Profile if you prefer not to appear in rankings.</p>
      </>
    ),
  },
  {
    id: 'security', title: 'Security',
    body: <p>Passwords are stored hashed, and the app talks to our server over HTTPS. No system is perfectly secure, so we cannot promise absolute security. If you believe your account has been accessed by someone else, change your password and contact us.</p>,
  },
  {
    id: 'changes', title: 'Changes to this policy',
    body: <p>If we change this policy we will update the date at the top. If the change is significant, we will also tell you in the app or by email.</p>,
  },
  {
    id: 'contact', title: 'Contact and grievances',
    body: (
      <>
        <p>For any question or complaint about your data, <Reach />. You can also use the <Link to="/contact">Contact Us page</Link>.</p>
        <GrievanceRows />
      </>
    ),
  },
];

export default function Privacy() {
  return <LegalPage title="Privacy Policy" lead={`This policy explains what ${B.brand} collects, why, who it is shared with, and the choices you have.`} sections={sections} />;
}
