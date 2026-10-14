// Every transactional mail goes through one layout: escaped by default, light, with a plain-text twin,
// the support/footer lines, and links built only from FRONTEND_URL.
const { test } = require('node:test');
const assert = require('node:assert');

process.env.FRONTEND_URL = 'https://app.example.test/';
const { emailTemplates: T } = require('../utils/email');

const XSS = '<img src=x onerror=alert(1)>';
const NASTY = `Tom "T" O'Neil & <b>Sons</b>`;
const all = (n, ex) => ({
  otp: T.otp(n, '123456'),
  resetPassword: T.resetPassword(n, '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f'),
  accountDeleted: T.accountDeleted(),
  examReminder: T.examReminder(n, ex, new Date('2026-10-14T10:00:00Z')),
  welcome: T.welcome(n, 'REF' + ex),
  results: T.results(n, ex, 120, 40, '3f2b8c1e-5d4a-4b7e-9c10-0a1b2c3d4e5f'),
  invoice: T.invoice(n, { number: 'PP-1', date: new Date('2026-10-14T10:00:00Z'), description: ex, testsAdded: 5, validTill: ex, amount: 49, gst: 0, total: 49, paymentId: 'pay_' + ex, razorpayInvoiceUrl: 'https://rzp.io/i/abc' }),
  contestResult: T.contestResult(n, ex, 2, ex),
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

test('line breaks in a name cannot inject extra lines into the text part or the subject', () => {
  const m = T.results('Asha\r\nBcc: evil@example.test', 'JEE\nMain', 1, 2, null);
  assert.ok(!/\n(Bcc|Main)/.test(m.subject) && !m.subject.includes('\n'));
  assert.ok(!/^Bcc:/m.test(m.text));
});

test('every template has a plain-text twin, the footer lines, the wordmark and no remote assets', () => {
  for (const [k, m] of Object.entries(all('Asha', 'JEE Main'))) {
    assert.ok(m.subject.includes('RankDesk') || /Welcome/.test(m.subject), `${k}: subject says RankDesk`);
    assert.ok(typeof m.text === 'string' && m.text.length > 40, `${k}: text`);
    for (const part of [m.html, m.text]) {
      assert.ok(part.includes('RankDesk by Nion Group'), `${k}: footer`);
      assert.ok(part.includes('support@rankdeskai.in'), `${k}: support address`);
      assert.ok(part.includes('Not affiliated with NTA, UPSC, SSC or any exam body.'), `${k}: honesty line`);
    }
    assert.ok(!/<img|<link|@import|url\(|<script|<style/i.test(m.html), `${k}: no remote or active content`);
    assert.ok(!/[ऀ-ॿ]/.test(m.html + m.text), `${k}: English only`);
    assert.ok(!/#0a0a0f|#1a1a26/i.test(m.html), `${k}: no dark background`);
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
  assert.ok(!T.resetPassword('A', '"><script>').html.includes('<script>'));
});

test('a link that is not http(s) is dropped rather than rendered', () => {
  const m = T.invoice('A', { number: 'PP-1', date: new Date(), description: 'x', testsAdded: 1, validTill: 'z', paymentId: 'p', amount: 49, gst: 0, total: 49, razorpayInvoiceUrl: 'javascript:alert(1)' });
  assert.ok(!/javascript:/i.test(m.html + m.text));
});

test('results mail states only the score it was given, with no promises', () => {
  const m = T.results('Asha', 'JEE Main', 120, 40, null);
  assert.ok(m.html.includes('40%') && m.text.includes('40%') && m.text.includes('score: 120'));
  assert.ok(!/guarantee|improve|rank up|selected|best/i.test(m.html + m.text));
});
