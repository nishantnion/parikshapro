const nodemailer = require('nodemailer');

const emailPort = parseInt(process.env.EMAIL_PORT || '587', 10);
const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'smtp.gmail.com',
  port: emailPort,
  secure: emailPort === 465,
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
});

const MAIL_CONFIGURED = () => !!(process.env.EMAIL_USER && process.env.EMAIL_PASS);

// Resolves to `{ sent: boolean, reason? }` and never reports a send that did not happen.
//
// It used to return nothing, so a caller could not tell "delivered" from "skipped because
// EMAIL_USER/EMAIL_PASS are not set", and /auth/resend-otp answered "OTP sent" either way.
// A student waiting on a code that was never going to arrive had no way to know. Callers
// that do not care (a welcome mail) can still ignore the result; callers that do (the
// verification code) now can say so.
//
// Still throws on an SMTP failure, as before, so existing .catch() handlers keep working.
// `text` is the optional plain-text alternative; every emailTemplates entry supplies one.
const sendMail = async ({ to, subject, html, text }) => {
  // Both, not just the user. nodemailer 10 refuses to authenticate without a
  // password where 8 would try and fail later, so a half-configured
  // environment used to throw from inside the transport instead of skipping
  // cleanly here.
  if (!MAIL_CONFIGURED()) {
    console.log(`[EMAIL SKIPPED - no config] To: ${to ? String(to).replace(/^(.).*(@.*)$/, '$1***$2') : '?'} | Subject: ${subject}`);
    return { sent: false, reason: 'not_configured' };
  }
  await transporter.sendMail({ from: process.env.EMAIL_FROM, to, subject, html, ...(text ? { text } : {}) });
  return { sent: true };
};

// Admin diagnostic: can this server actually log in to its mail account? SMTP auth
// failures (a revoked Gmail app password, 2FA turned off) are silent in every other
// path — the send is fire-and-forget — so without this the only symptom is "no code
// arrives". Reports booleans and Google's own error text, never the credentials.
const mailStatus = async () => {
  const out = {
    configured: MAIL_CONFIGURED(),
    user_set: !!process.env.EMAIL_USER,
    pass_set: !!process.env.EMAIL_PASS,
    from_set: !!process.env.EMAIL_FROM,
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: emailPort,
    smtp_login: 'skipped',
  };
  if (!out.configured) return out;
  try {
    await Promise.race([
      transporter.verify(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 10s')), 10000)),
    ]);
    out.smtp_login = 'ok';
  } catch (err) {
    out.smtp_login = 'failed';
    const msg = String(err.message || err);
    // Never echo the account or the password back, even if a server reply quotes them.
    out.error = [process.env.EMAIL_USER, process.env.EMAIL_PASS].filter(Boolean).sort((a, b) => b.length - a.length).reduce((m, v) => m.split(v).join('***'), msg).slice(0, 300);
  }
  return out;
};

// ── Shared layout ─────────────────────────────────────────────────────────────
// One email-client-safe shell for every mail: tables + inline CSS (no <style>, remote fonts or images),
// light colours only (dark backgrounds get mangled by Gmail/Outlook dark modes), 560px max.
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'support@rankdeskai.in';
const FONT = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const INK = '#1a1a2e', MUTED = '#5a6072', LINE = '#e3e5ea';
// Mirrors routes/auth.js: a referred sign-up starts with 7 free tests instead of 5; the referrer gets +1 when that friend verifies
// their email (not added if the referrer's paid pack has ended).
const REFERRAL = 'Friends who sign up with your code get 2 extra free tests. You get 1 free test for each friend who verifies their email (not added if your paid pack has ended).';
const NOTE ='Questions on RankDesk are written by AI for practice and can contain errors. Not affiliated with NTA, UPSC, SSC or any exam body.';

// Every value interpolated into HTML goes through `h`, which escapes it unless it is already Safe markup
// (another `h` result or raw()). Escaping is therefore the default; forgetting it is not possible by accident.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Safe(s);
const h = (strs, ...vals) => new Safe(strs.reduce((o, s, i) => o + s + (i < vals.length ? (vals[i] instanceof Safe ? vals[i].s : esc(vals[i])) : ''), ''));
const t = (v) => String(v ?? '').replace(/\s+/g, ' ').trim(); // plain text / subject: one line, no injected line breaks
const sx = (x) => x instanceof Safe ? x.s : esc(x); // a plain string reaching a Safe slot is escaped, never inserted raw
const who = (n) => [...t(n)].slice(0, 60).join('') || 'there'; // by code point, so an emoji is never cut in half
let warnedNoBase = 0; // resetPassword logs a missing FRONTEND_URL once
const base = () => String(process.env.FRONTEND_URL || '').replace(/\/+$/, '');
// http(s) for our own FRONTEND_URL links (local dev is http); https only for third-party links. Anything else
// (javascript:, relative, 'undefined/..') gets no link.
const okUrl = (u, httpsOnly) => (httpsOnly ? /^https:\/\/[^\s"'<>]+$/i : /^https?:\/\/[^\s"'<>]+$/i).test(String(u || ''));

const para = (x) => h`<p style="margin:0 0 16px;font:400 16px/24px ${raw(FONT)};color:${raw(INK)};">${x}</p>`;
const small = (x) => h`<p style="margin:0 0 16px;font:400 14px/21px ${raw(FONT)};color:${raw(MUTED)};">${x}</p>`;
const box = (inner) => h`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td align="center" bgcolor="#f4f5f7" style="background:#f4f5f7;border:1px solid ${raw(LINE)};border-radius:10px;padding:20px 12px;">${inner}</td></tr></table>`;
const row = (k, v, big) => h`<tr><td style="padding:${raw(big ? '14px 0 0' : '7px 0')};${raw(big ? `border-top:1px solid ${LINE};` : '')}font:${raw(big ? '700 16px/22px' : '400 15px/22px')} ${raw(FONT)};color:${raw(big ? INK : MUTED)};">${k}</td><td align="right" style="padding:${raw(big ? '14px 0 0' : '7px 0')};${raw(big ? `border-top:1px solid ${LINE};` : '')}font:${raw(big ? '800 20px/22px' : '600 15px/22px')} ${raw(FONT)};color:${raw(INK)};">${v}</td></tr>`;
const rows = (rs) => h`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">${raw(rs.map(sx).join(''))}</table>`;
// Bulletproof button: a filled table cell (Outlook ignores padding on <a>) with the link filling it.
const button = (label, url) => !okUrl(url) ? '' : h`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td align="center" bgcolor="#f7b731" style="background:#f7b731;border-radius:8px;"><a href="${url}" target="_blank" style="display:inline-block;padding:14px 28px;font:700 16px/20px ${raw(FONT)};color:${raw(INK)};text-decoration:none;border-radius:8px;">${label}</a></td></tr></table>`;
const textLink = (label, url) => !okUrl(url, true) ? '' : h`<p style="margin:0 0 16px;font:400 14px/21px ${raw(FONT)};"><a href="${url}" target="_blank" style="color:${raw(INK)};text-decoration:underline;">${label}</a></p>`;

// pre: hidden inbox preview. body: Safe or array of Safe. text: plain-text lines (the footer is appended).
// cta: { label, url } — dropped, in both parts, unless the url is http(s). alt: same but https only (third-party link).
// `after` sits below them. Body/after items that are plain strings are escaped.
const render = ({ pre, title, body, after = '', text, cta, alt }) => {
  const parts = [].concat(body).map(sx).join('');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(title)}</title></head>`
    + `<body style="margin:0;padding:0;background:#f4f5f7;"><div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#f4f5f7;mso-hide:all;">${esc(pre)}${'&nbsp;&zwnj;'.repeat(40)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f5f7" style="background:#f4f5f7;"><tr><td align="center" style="padding:24px 12px;">`
    + `<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;table-layout:fixed;overflow-wrap:anywhere;word-break:break-word;">`
    + `<tr><td style="padding:0 4px 16px;font:800 26px/30px ${FONT};color:${INK};"><span style="color:${INK};">Rank</span><span style="color:#9a5b00;">Desk</span></td></tr>`
    + `<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${LINE};border-top:4px solid #f7b731;border-radius:10px;padding:28px 24px 8px;">`
    + `<h1 style="margin:0 0 16px;font:700 24px/30px ${FONT};color:${INK};">${esc(title)}</h1>${parts}${cta ? button(cta.label, cta.url) : ''}${alt ? textLink(alt.label, alt.url) : ''}${[].concat(after).map(sx).join('')}</td></tr>`
    + `<tr><td style="padding:20px 8px 0;font:400 13px/20px ${FONT};color:${MUTED};text-align:center;"><strong style="color:${INK};">RankDesk by Nion Group</strong><br>Need help? <a href="mailto:${esc(SUPPORT_EMAIL)}" style="color:${MUTED};text-decoration:underline;">${esc(SUPPORT_EMAIL)}</a><br><span style="display:block;padding-top:8px;">${esc(NOTE)}</span></td></tr>`
    + `</table></td></tr></table></body></html>`;
  const links = [cta && okUrl(cta.url) && cta, alt && okUrl(alt.url, true) && alt].filter(Boolean).map(l => `${l.label}: ${l.url}`);
  return { html, text: [...text, ...(links.length ? ['', ...links] : []), '', '--', 'RankDesk by Nion Group', `Need help? ${SUPPORT_EMAIL}`, NOTE].join('\n') };
};

const emailTemplates = {
  otp: (name, otp) => ({
    subject: 'RankDesk — Verify your email',
    ...render({
      pre: `Your RankDesk verification code is ${t(otp)}. It is valid for 10 minutes.`,
      title: 'Verify your email',
      body: [para(h`Hi ${who(name)}, enter this code in RankDesk to verify your email address.`),
        box(h`<div style="font:800 36px/44px 'Courier New',Courier,monospace;letter-spacing:8px;color:${raw(INK)};">${t(otp)}</div><div style="font:400 14px/20px ${raw(FONT)};color:${raw(MUTED)};padding-top:6px;">Valid for 10 minutes</div>`),
        small('Never share this code with anyone. If you did not request it, you can ignore this email.')],
      text: [`Hi ${who(name)},`, '', `Your RankDesk verification code is: ${t(otp)}`, 'It is valid for 10 minutes.', '', 'Never share this code with anyone. If you did not request it, you can ignore this email.'],
    }),
  }),

  resetPassword: (name, token) => { const cta = { label: 'Reset password', url: `${base()}/reset-password?token=${encodeURIComponent(t(token))}` };
    // Without FRONTEND_URL the link is dropped and the mail would carry no way to reset. Say so, once, instead of failing silently.
    if (!okUrl(cta.url) && !warnedNoBase++) console.error('[email] FRONTEND_URL is missing or not http(s): password-reset emails are being sent WITHOUT a reset link');
    return ({
    subject: 'RankDesk — Reset your password',
    ...render({
      pre: 'Use this link within 1 hour to choose a new password.',
      title: 'Reset your password',
      body: [para(h`Hi ${who(name)}, we got a request to reset your RankDesk password. The link below works for 1 hour.`)],
      after: small('If you did not ask for this, ignore this email and your password stays as it is.'),
      text: [`Hi ${who(name)},`, '', 'We got a request to reset your RankDesk password. The link below works for 1 hour.', '', 'If you did not ask for this, ignore this email and your password stays as it is.'],
      cta,
    }),
  }); },

  accountDeleted: () => ({
    subject: 'RankDesk — your account has been deleted',
    ...render({
      pre: 'Your RankDesk account and its data have been removed.',
      title: 'Your RankDesk account has been deleted',
      body: [para('Your profile, tests, answers, notes and forum posts have been removed.'),
        para('In our own records, payment records are kept for accounting without your name or email. A one-way keyed fingerprint of your email is also kept, so the sign-up offer cannot be claimed twice. The payment processor (Razorpay) keeps its own record of the payment.'),
        small(`If you did not do this, write to ${SUPPORT_EMAIL}.`)],
      text: ['Your profile, tests, answers, notes and forum posts have been removed.', '', 'In our own records, payment records are kept for accounting without your name or email. A one-way keyed fingerprint of your email is also kept, so the sign-up offer cannot be claimed twice. The payment processor (Razorpay) keeps its own record of the payment.', '', `If you did not do this, write to ${SUPPORT_EMAIL}.`],
    }),
  }),

  // Says "at <time>", not "in 30 minutes": the 30m tier fires anywhere in (15, 30] minutes before the start.
  examReminder: (name, examName, scheduledAt) => { const d = new Date(scheduledAt), ist = (o) => d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...o }), time = ist({ hour: 'numeric', minute: '2-digit' }) + ' IST', at = ist({ day: 'numeric', month: 'short' }) + ', ' + time; return ({
    subject: `RankDesk — ${t(examName)} starts at ${time}`,
    ...render({
      pre: `Your scheduled ${t(examName)} test is at ${at}.`,
      title: `Your test starts at ${time}`,
      body: [para(h`Hi ${who(name)}, your scheduled test is coming up.`),
        box(h`<div style="font:700 18px/26px ${raw(FONT)};color:${raw(INK)};">${t(examName)}</div><div style="font:400 15px/22px ${raw(FONT)};color:${raw(MUTED)};padding-top:4px;">${at}</div>`)],
      text: [`Hi ${who(name)},`, '', 'Your scheduled test is coming up.', `${t(examName)}: ${at}`],
      cta: { label: 'Open RankDesk', url: `${base()}/dashboard` },
    }),
  }); },

  welcome: (name, referralCode) => ({
    subject: 'Welcome to RankDesk',
    ...render({
      pre: 'Your account is ready. Your free mock tests are waiting in your dashboard.',
      title: 'Welcome to RankDesk',
      body: [para(h`Hi ${who(name)}, your account is ready, with free mock tests added to it. Pick an exam, take an AI-generated practice paper, then review your answers afterwards.`),
        referralCode ? box(h`<div style="font:400 14px/20px ${raw(FONT)};color:${raw(MUTED)};">Your referral code</div><div style="font:800 24px/32px 'Courier New',Courier,monospace;letter-spacing:3px;color:${raw(INK)};padding-top:2px;">${t(referralCode)}</div>`) : '',
        ...(referralCode ? [small(REFERRAL)] : [])],
      text: [`Hi ${who(name)},`, '', 'Your account is ready, with free mock tests added to it. Pick an exam, take an AI-generated practice paper, then review your answers afterwards.', ...(referralCode ? ['', `Your referral code: ${t(referralCode)}`, REFERRAL] : [])],
      cta: { label: 'Open RankDesk', url: base() },
    }),
  }),

  // `/results` alone is not a route (only /results/:id is), so it landed on the dashboard. Link to this
  // attempt's own result when we have its id, else to the list of finished tests.
  results: (name, examName, score, percentage, attemptId) => { const cta = { label: 'View your result', url: `${base()}${/^[0-9a-f-]{36}$/i.test(String(attemptId || '')) ? '/results/' + attemptId : '/my-tests'}` }; return ({
    subject: `RankDesk — your ${t(examName)} result is ready`,
    ...render({
      pre: `${t(examName)}: ${t(percentage)}% (score ${t(score)}). Open RankDesk to review your answers.`,
      title: 'Your result is ready',
      body: [para(h`Hi ${who(name)}, you finished ${t(examName)}.`),
        box(h`<div style="font:800 52px/58px ${raw(FONT)};color:${raw(INK)};">${t(percentage)}%</div><div style="font:400 15px/22px ${raw(FONT)};color:${raw(MUTED)};padding-top:4px;">Score: ${t(score)}</div>`)],
      text: [`Hi ${who(name)},`, '', `You finished ${t(examName)}.`, `${t(percentage)}% (score: ${t(score)})`],
      cta,
    }),
  }); },

  // A GST line and the word "invoice" appear only when tax was actually charged (invoice.gst > 0). The business is
  // unregistered until GST_RATE is set, so by default this is a plain payment receipt.
  invoice: (name, invoice) => { const taxed = Number(invoice.gst) > 0;
    // Totals are rounded to whole rupees, so the GST amount is only approximately rate x price. Print "(x%)" only when
    // it is exactly that (rate = the one stored on the order); otherwise show the amount alone rather than claim a rate.
    const pct = taxed && invoice.gstRate > 0 && Math.abs(invoice.amount * invoice.gstRate - invoice.gst) < 0.005 ? Math.round(invoice.gstRate * 10000) / 100 : 0;
    const doc = taxed ? 'Invoice' : 'Receipt';
    const date = new Date(invoice.date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
    const gstLabel = `GST${pct ? ` (${pct}%)` : ''}`;
    const dl = taxed ? 'official Razorpay invoice' : 'payment receipt';
    return ({
    subject: `RankDesk — Payment confirmed, ${doc} ${t(invoice.number)}`,
    ...render({
      pre: `Payment received: ₹${t(invoice.total)}. Your ${doc.toLowerCase()} ${t(invoice.number)} is below.`,
      title: 'Payment confirmed',
      body: [para(h`Hi ${who(name)}, your payment was successful. Here is your ${doc.toLowerCase()}.`),
        rows([row(`${doc} no.`, t(invoice.number)), row('Date', date), row('Plan', t(invoice.description)), row('Tests added', t(invoice.testsAdded)), row('Valid till', t(invoice.validTill)),
          ...(taxed ? [row('Subtotal', `₹${t(invoice.amount)}`), row(gstLabel, `₹${t(invoice.gst)}`)] : []), row('Total paid', `₹${t(invoice.total)}`, true)]),
        small(h`Payment ID: ${t(invoice.paymentId)}`)],
      after: small(`Keep this email as your payment receipt. For help, write to ${SUPPORT_EMAIL}.`),
      text: [`Hi ${who(name)},`, '', `Payment confirmed. Your ${doc.toLowerCase()}:`, `${doc} no.: ${t(invoice.number)}`, `Date: ${date}`, `Plan: ${t(invoice.description)}`, `Tests added: ${t(invoice.testsAdded)}`, `Valid till: ${t(invoice.validTill)}`,
        ...(taxed ? [`Subtotal: ₹${t(invoice.amount)}`, `${gstLabel}: ₹${t(invoice.gst)}`] : []), `Total paid: ₹${t(invoice.total)}`, `Payment ID: ${t(invoice.paymentId)}`, '', `Keep this email as your payment receipt. For help, write to ${SUPPORT_EMAIL}.`],
      cta: { label: 'Open RankDesk', url: `${base()}/dashboard` },
      alt: { label: `View or download your ${dl}`, url: invoice.razorpayInvoiceUrl },
    }),
  }); },
};

module.exports = { sendMail, mailStatus, emailTemplates, render }; // render: exported for tests
