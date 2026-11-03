// Every transactional mail goes through one layout: escaped by default, light, with a plain-text twin,
// the support/footer lines, and links built only from FRONTEND_URL.
const { test } = require('node:test');
const assert = require('node:assert');

process.env.FRONTEND_URL = 'https://app.example.test/';
const { emailTemplates: T, render } = require('../utils/email');

const XSS = '<img src=x onerror=alert(1)>';
const NASTY = `Tom "T" O'Neil & <b>Sons</b>`;
const all = (n, ex) => ({
  otp: T.otp(n, '123456'),
  resetPassword: T.resetPassword(n, '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f'),
  accountDeleted: T.accountDeleted(),
  googleLinked: T.googleLinked(n),
  examReminder: T.examReminder(n, ex, new Date('2026-10-14T10:00:00Z')),
  welcome: T.welcome(n, 'REF' + ex),
  results: T.results(n, ex, 120, 40, '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f'),
  invoice: T.invoice(n, { number: 'PP-1', date: new Date('2026-10-14T10:00:00Z'), description: ex, testsAdded: 5, validTill: ex, amount: 49, gst: 0, total: 49, paymentId: 'pay_' + ex, razorpayInvoiceUrl: 'https://rzp.io/i/abc' }),
});

test('user-controlled values are HTML-escaped in every template', () => {
  for (const [k, m] of Object.entries(all(XSS, XSS))) {
    assert.ok(!m.html.includes('<img'), `${k}: raw tag in html`);
    assert.ok(!/onerror=/.test(m.html.replace(/&lt;img src=x onerror=alert\(1\)&gt;/g, '')), `${k}: unescaped attribute payload`);
    if (k !== 'otp' && k !== 'resetPassword' && k !== 'accountDeleted') assert.ok(m.html.includes('&lt;img src=x onerror=alert(1)&gt;'), `${k}: escaped form present`);
  }
});

test('quotes and ampersands come out escaped in html, and stay literal single-line text in the plain part', () => {
  for (const [k, m] of Object.entries(all(NASTY, NASTY))) {
    assert.ok(!m.html.includes('<b>Sons'), `${k}: raw <b> in html`);
    assert.ok(!/Tom "T"|O'Neil &/.test(m.html), `${k}: raw quote/ampersand in html`);
  }
  const w = T.welcome(NASTY, 'ABC123');
  assert.ok(w.html.includes('Tom &quot;T&quot; O&#39;Neil &amp; &lt;b&gt;Sons&lt;/b&gt;'));
  assert.ok(w.text.includes(NASTY), 'text/plain is not HTML: shown as typed, not entity-encoded');
});

test('line breaks in a name or exam name are collapsed to one line in the subject and the text part', () => {
  // Header injection is also blocked by nodemailer; collapsing keeps the text and subject single-line regardless.
  const m = T.results('Asha\r\nBcc: evil@example.test', 'JEE\nMain', 1, 2, null);
  assert.strictEqual(m.subject, 'RankDesk — your JEE Main result is ready');
  assert.strictEqual(m.text.split('\n')[0], 'Hi Asha Bcc: evil@example.test,');
  assert.ok(!/^Bcc:/m.test(m.text));
});

test('a plain string handed to the layout is escaped, never inserted as markup', () => {
  const m = render({ pre: '<p>', title: '<t>', body: ['<b>body</b>', '<i>x</i>'], after: '<u>after</u>', text: ['x'] });
  for (const raw of ['<b>body</b>', '<i>x</i>', '<u>after</u>']) assert.ok(!m.html.includes(raw), raw);
  assert.ok(m.html.includes('&lt;b&gt;body&lt;/b&gt;') && m.html.includes('&lt;u&gt;after&lt;/u&gt;'));
  assert.ok(!m.html.includes('<t>') && m.html.includes('&lt;t&gt;') && m.html.includes('&lt;p&gt;&nbsp;'));
});

test('the user-chosen name is never in the 24px heading', () => {
  for (const [k, m] of Object.entries(all('Zed Unique', 'JEE Main'))) assert.ok(!/<h1[^>]*>[^<]*Zed Unique/.test(m.html), `${k}: name in heading`);
  assert.ok(T.welcome('Zed Unique', 'ABC').html.includes('Hi Zed Unique, your account is ready'));
});

test('name truncation counts code points, so an emoji at the boundary is kept whole', () => {
  const html = T.otp('a'.repeat(59) + '😀zzz', '123456').html;
  assert.ok(html.includes('a'.repeat(59) + '😀,'), 'the 60th character is the whole emoji, nothing after it');
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(html), 'no lone surrogate');
  assert.ok(T.otp('', '1').html.includes('Hi there,'));
});

test('every template has a plain-text twin, the footer lines, the wordmark and no remote assets', () => {
  for (const [k, m] of Object.entries(all('Asha', 'JEE Main'))) {
    assert.ok(m.subject.includes('RankDesk'), `${k}: subject says RankDesk`);
    assert.ok(typeof m.text === 'string' && m.text.length > 40, `${k}: text`);
    for (const part of [m.html, m.text]) {
      assert.ok(part.includes('RankDesk by Nion Group'), `${k}: footer`);
      assert.ok(part.includes('support@rankdeskai.in'), `${k}: support address`);
      assert.ok(part.includes('Not affiliated with NTA, UPSC, SSC or any exam body.'), `${k}: honesty line`);
    }
    assert.ok(!/<img|<link|@import|url\(|<script/i.test(m.html) && (m.html.match(/<style/g) || []).length === 1, `${k}: no remote or active content, exactly one <style> block`);
    assert.ok(!/[ऀ-ॿ]/.test(m.html + m.text), `${k}: English only`);
    const inline = m.html.replace(/<style>[\s\S]*?<\/style>/, ''); // the dark-mode overrides live only in <style>
    assert.ok(!/#0a0a0f|#1a1a26|#f7b731|#9a5b00|#1a1a2e/i.test(inline), `${k}: no old dark or amber colours inline`);
    assert.ok(inline.includes('#F5F7FA') && inline.includes('#2563EB') && inline.includes('#E5E9F0'), `${k}: the app's light tokens`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(m.subject), `${k}: no emoji in the subject`);
    assert.ok(/<table/.test(m.html) && /max-width:560px/.test(m.html) && /display:none/.test(m.html), `${k}: table layout and preheader`);
  }
});

test('the OTP is in the box and in the text; the reset and CTA links come only from FRONTEND_URL', () => {
  const o = T.otp('Asha', '654321');
  assert.ok(o.html.includes('>654321<') && o.text.includes('654321'));
  const r = T.resetPassword('Asha', '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f');
  assert.ok(r.html.includes('href="https://app.example.test/reset-password?token=3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f"'));
  assert.ok(r.text.includes('https://app.example.test/reset-password?token=3f2b8c1e'));
  const hrefs = (html) => [...html.matchAll(/href="([^"]*)"/g)].map(x => x[1]);
  for (const [k, m] of Object.entries(all(XSS, XSS))) for (const u of hrefs(m.html)) assert.ok(/^(https:\/\/app\.example\.test(\/|$)|https:\/\/rzp\.io\/i\/abc$|mailto:support@rankdeskai\.in$)/.test(u), `${k}: href ${u}`);
  // a hostile token is encoded, never spliced into the URL
  const hostile = T.resetPassword('A', '"><script>');
  for (const part of [hostile.html, hostile.text]) assert.ok(part.includes('token=%22%3E%3Cscript%3E'), 'percent-encoded in the link');
  assert.ok(!hostile.html.includes('<script>'));
  const amp = T.resetPassword('A', 'a&b#c=d');
  for (const part of [amp.html, amp.text]) assert.ok(part.includes('token=a%26b%23c%3Dd'), '& # = cannot add a parameter or fragment');
});

test('a link that is not http(s) is dropped rather than rendered', () => {
  const m = T.invoice('A', { number: 'PP-1', date: new Date(), description: 'x', testsAdded: 1, validTill: 'z', paymentId: 'p', amount: 49, gst: 0, total: 49, razorpayInvoiceUrl: 'javascript:alert(1)' });
  assert.ok(!/javascript:/i.test(m.html + m.text));
});

test('the third-party invoice link must be https; http, javascript: and relative links are not rendered', () => {
  const inv = (u) => T.invoice('A', { number: 'PP-1', date: new Date(), description: 'x', testsAdded: 1, validTill: 'z', paymentId: 'p', amount: 49, gst: 0, total: 49, razorpayInvoiceUrl: u });
  for (const bad of ['http://evil.test/i/abc', 'javascript:alert(1)', '/i/abc', '//evil.test', undefined]) { const m = inv(bad); assert.ok(!m.html.includes('evil.test') && !/View or download/.test(m.html + m.text), String(bad)); }
  const ok = inv('https://rzp.io/i/abc'); assert.ok(ok.html.includes('href="https://rzp.io/i/abc"') && ok.text.includes('https://rzp.io/i/abc'));
});

test('FRONTEND_URL links may be http (local dev)', () => {
  const was = process.env.FRONTEND_URL; process.env.FRONTEND_URL = 'http://localhost:3000';
  try { assert.ok(T.results('A', 'X', 1, 2, null).html.includes('href="http://localhost:3000/my-tests"')); } finally { process.env.FRONTEND_URL = was; }
});

test('times are shown in IST whatever the server zone is', () => {
  const r = T.examReminder('Asha', 'JEE Main', new Date('2026-10-14T10:00:00Z'));
  assert.ok(r.html.includes('3:30 pm IST') && r.text.includes('3:30 pm IST') && r.subject.includes('3:30 pm IST'));
  assert.ok(!/in 30 minutes/.test(r.subject + r.html + r.text), 'the 30m tier fires anywhere in (15, 30] minutes, so no countdown is claimed');
  const inv = T.invoice('Asha', { number: 'PP-1', date: new Date('2026-10-14T20:00:00Z'), description: 'x', testsAdded: 1, validTill: 'z', paymentId: 'p', amount: 49, gst: 0, total: 49 });
  assert.ok(inv.html.includes('15 Oct 2026') && inv.text.includes('15 Oct 2026'), '20:00Z is already the 15th in IST');
});

test('referral copy says what auth.js does: +2 for the friend, +1 for the referrer per verified friend', () => {
  const w = T.welcome('A', 'ABC123');
  for (const part of [w.html, w.text]) assert.ok(part.includes('get 2 extra free tests') && part.includes('1 free test for each friend who verifies their email'));
  assert.ok(!T.welcome('A', '').html.includes('referral code'), 'no code, no referral block');
});

test('the layout has no contestResult mail (nothing sends one)', () => assert.strictEqual(T.contestResult, undefined));

test('resetPassword logs once when FRONTEND_URL is unset, and then carries no link', () => {
  const was = process.env.FRONTEND_URL, err = console.error, logged = []; delete process.env.FRONTEND_URL; console.error = (...a) => logged.push(a.join(' '));
  try { const a = T.resetPassword('A', 'tok'), b = T.resetPassword('A', 'tok'); assert.ok(!a.html.includes('href="/') && !/reset-password/.test(a.text + b.html)); }
  finally { console.error = err; process.env.FRONTEND_URL = was; }
  assert.strictEqual(logged.length, 1); assert.ok(/FRONTEND_URL/.test(logged[0]));
});

test('googleLinked: says a Google account was linked, points at password reset and support, and the name stays out of the heading', () => {
  const m = T.googleLinked('Asha Verma');
  assert.match(m.subject, /Google sign-in linked/);
  assert.ok(m.html.includes('a Google account was just linked') && m.text.includes('A Google account was just linked'));
  assert.ok(m.html.includes('href="https://app.example.test/forgot-password"') && m.text.includes('Reset password: https://app.example.test/forgot-password'));
  assert.ok(/If this was not you/.test(m.text) && !/<h1[^>]*>[^<]*Asha/.test(m.html));
});

test('results mail states only the score it was given, with no promises', () => {
  const m = T.results('Asha', 'JEE Main', 120, 40, null);
  assert.ok(m.html.includes('40%') && m.text.includes('40%') && m.text.includes('score: 120'));
  assert.ok(!/guarantee|improve|rank up|selected|best/i.test(m.html + m.text));
  assert.ok(!/#(10B981|EF4444|F59E0B|047857|B91C1C|B45309)/i.test(m.html.replace(/<style>[\s\S]*?<\/style>/, '')), 'the headline number is ink, never red/green/amber');
});

test('results mail renders a negative score and percentage as given, not as 0', () => {
  const m = T.results('Asha', 'JEE Main', -0.96, -6, null);
  assert.ok(m.html.includes('-6%') && m.html.includes('-0.96'));
  assert.ok(m.text.includes('-6% (score: -0.96)'));
});
