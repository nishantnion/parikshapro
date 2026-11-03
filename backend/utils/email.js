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

// Blanks the mail account and its password out of an SMTP error text, which can quote them. Also used before logging a failed test mail.
const redactSecrets = (msg) => [process.env.EMAIL_USER, process.env.EMAIL_PASS].filter(Boolean).sort((a, b) => b.length - a.length).reduce((m, v) => m.split(v).join('***'), String(msg));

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
    out.error = redactSecrets(msg).slice(0, 300);
  }
  return out;
};

// ── Shared layout ─────────────────────────────────────────────────────────────
// One email-client-safe shell for every mail: tables + inline CSS, no images or remote fonts, 560px max. Colours are the
// app's light tokens (frontend/src/styles/tokens.css) as hex. The one <style> block only carries a dark-mode override and
// a small-screen tweak; every colour is also inline, so a client that strips <style> still gets the light design.
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'support@rankdeskai.in';
const FONT = "'DM Sans',-apple-system,'Segoe UI',Roboto,Arial,sans-serif"; // the app's font; clients without it fall back
const MONO = "'SF Mono',Menlo,Consolas,'Courier New',monospace";
const BLUE = '#2563EB', SOFT = '#EFF4FF', PAGE = '#F5F7FA', CARD2 = '#F8FAFC', LINE = '#E5E9F0', INK = '#0F172A', INK2 = '#475569', INK3 = '#64748B';
// Classes exist only so the dark block can override the inline colours (!important beats inline).
const CSS = '@media (prefers-color-scheme:dark){.pg{background:#0E1522!important}.cd{background:#16203A!important;border-color:#28344F!important}.hd,.pn{background:#1B2742!important;border-color:#28344F!important}'
  + '.sf{background:#1E2D52!important;border-color:#3A5088!important}.i1{color:#E8EDF5!important}.i2{color:#AAB6C9!important}.i3{color:#9AA8C2!important}.bl{color:#93C5FD!important}.ln{border-color:#28344F!important}'
  + '.bt,.mk{background:#3B82F6!important}.ba,.mk{color:#0B1220!important}}'
  + '@media (max-width:480px){.pd{padding:24px 20px!important}.bt-t{width:100%!important}.ba{display:block!important}}';
// Mirrors routes/auth.js: a referred sign-up starts with 7 free tests instead of 5; the referrer gets +1 when that friend verifies
// their email (not added if the referrer's paid pack has ended).
const REFERRAL = 'Friends who sign up with your code get 2 extra free tests. You get 1 free test for each friend who verifies their email (not added if your paid pack has ended).';
const NOTE = 'Questions on RankDesk are written by AI for practice and can contain errors. Not affiliated with NTA, UPSC, SSC or any exam body.';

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

const para = (x) => h`<p class="i2" style="margin:0 0 16px;font:400 16px/26px ${raw(FONT)};color:${raw(INK2)};">${x}</p>`;
const small = (x) => h`<p class="i3" style="margin:0 0 16px;font:400 14px/22px ${raw(FONT)};color:${raw(INK3)};">${x}</p>`;
// Blue-soft box with a dashed border: the OTP and the referral code.
const box = (inner) => h`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td class="sf" align="center" bgcolor="${raw(SOFT)}" style="background:${raw(SOFT)};border:1px dashed #BFD3FF;border-radius:12px;padding:20px 12px;">${inner}</td></tr></table>`;
// Neutral summary card (card-2 + hairline border) for result / reminder / receipt details.
const panel = (inner) => h`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;"><tr><td class="pn" bgcolor="${raw(CARD2)}" style="background:${raw(CARD2)};border:1px solid ${raw(LINE)};border-radius:12px;padding:4px 16px;">${inner}</td></tr></table>`;
// Two-column detail rows with hairline dividers. [label, value, emphasised]; `lead` also puts a divider above the first row.
const rows = (rs, lead) => h`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${raw(rs.map(([k, v, big], i) => { const b = i || lead ? `border-top:1px solid ${LINE};` : '';
  return sx(h`<tr><td class="ln i2" style="padding:12px 12px 12px 0;${raw(b)}font:${raw(big ? '700 16px/22px' : '400 15px/22px')} ${raw(FONT)};color:${raw(big ? INK : INK2)};">${k}</td><td class="ln i1" align="right" style="padding:12px 0;${raw(b)}font:${raw(big ? '800 20px/22px' : '600 15px/22px')} ${raw(FONT)};color:${raw(INK)};">${v}</td></tr>`); }).join(''))}</table>`;
// Bulletproof button: a filled table cell (Outlook ignores padding on <a>) with the link filling it. 48px tall, full width on phones.
const button = (label, url) => !okUrl(url) ? '' : h`<table role="presentation" class="bt-t" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td class="bt" align="center" bgcolor="${raw(BLUE)}" style="background:${raw(BLUE)};border-radius:12px;"><a class="ba" href="${url}" target="_blank" style="display:inline-block;padding:14px 28px;font:700 16px/20px ${raw(FONT)};color:#FFFFFF;text-decoration:none;border-radius:12px;">${label}</a></td></tr></table>`;
const textLink = (label, url) => !okUrl(url, true) ? '' : h`<p style="margin:0 0 16px;font:400 14px/22px ${raw(FONT)};"><a class="bl" href="${url}" target="_blank" style="color:${raw(BLUE)};text-decoration:underline;">${label}</a></p>`;

// pre: hidden inbox preview. body: Safe or array of Safe. text: plain-text lines (the footer is appended).
// cta: { label, url } — dropped, in both parts, unless the url is http(s). alt: same but https only (third-party link).
// `after` sits below them. Body/after items that are plain strings are escaped.
const render = ({ pre, title, body, after = '', text, cta, alt }) => {
  const parts = [].concat(body).map(sx).join('');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${esc(title)}</title><style>:root{color-scheme:light dark;supported-color-schemes:light dark}${CSS}</style></head>`
    + `<body class="pg" style="margin:0;padding:0;background:${PAGE};"><div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${PAGE};mso-hide:all;">${esc(pre)}${'&nbsp;&zwnj;'.repeat(40)}</div>`
    + `<table role="presentation" class="pg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background:${PAGE};"><tr><td align="center" style="padding:24px 12px;">`
    + `<table role="presentation" class="cd" width="560" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:100%;max-width:560px;background:#FFFFFF;border:1px solid ${LINE};border-radius:16px;border-collapse:separate;overflow:hidden;table-layout:fixed;overflow-wrap:anywhere;word-break:break-word;">`
    + `<tr><td class="hd ln" bgcolor="${CARD2}" style="background:${CARD2};border-bottom:1px solid ${LINE};padding:16px 32px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`
    + `<td class="mk" width="28" height="28" align="center" bgcolor="${BLUE}" style="width:28px;height:28px;background:${BLUE};border-radius:8px;color:#FFFFFF;font:800 16px/28px ${FONT};">R</td>`
    + `<td class="i1" style="padding-left:10px;font:800 20px/28px ${FONT};color:${INK};">RankDesk <span class="i3" style="font:500 12px/16px ${FONT};color:${INK3};padding-left:4px;">by Nion Group</span></td></tr></table></td></tr>`
    + `<tr><td class="pd" style="padding:32px 32px 16px;"><h1 class="i1" style="margin:0 0 16px;font:700 26px/32px ${FONT};color:${INK};">${esc(title)}</h1>${parts}${cta ? button(cta.label, cta.url) : ''}${alt ? textLink(alt.label, alt.url) : ''}${[].concat(after).map(sx).join('')}</td></tr>`
    + `</table>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;"><tr><td class="i2" align="center" style="padding:20px 8px 0;font:400 13px/20px ${FONT};color:${INK2};"><strong class="i1" style="color:${INK};">RankDesk by Nion Group</strong><br>Need help? <a class="i2" href="mailto:${esc(SUPPORT_EMAIL)}" style="color:${INK2};text-decoration:underline;">${esc(SUPPORT_EMAIL)}</a><br><span style="display:block;padding-top:8px;">${esc(NOTE)}</span></td></tr></table>`
    + `</td></tr></table></body></html>`;
  const links = [cta && okUrl(cta.url) && cta, alt && okUrl(alt.url, true) && alt].filter(Boolean).map(l => `${l.label}: ${l.url}`);
  return { html, text: [...text, ...(links.length ? ['', ...links] : []), '', '--', 'RankDesk by Nion Group', `Need help? ${SUPPORT_EMAIL}`, NOTE].join('\n') };
};

const emailTemplates = {
  otp: (name, otp) => ({
    subject: 'RankDesk — Verify your email',
    ...render({
      pre: `Your RankDesk verification code is ${t(otp)}. Enter it in the app within 10 minutes.`,
      title: 'Verify your email',
      body: [para(h`Hi ${who(name)}, enter this code in RankDesk to verify your email address and finish setting up your account.`),
        box(h`<div class="bl" style="font:800 38px/46px ${raw(MONO)};letter-spacing:8px;color:${raw(BLUE)};">${t(otp)}</div><div class="i2" style="font:400 14px/20px ${raw(FONT)};color:${raw(INK2)};padding-top:6px;">Valid for 10 minutes</div>`),
        small('Never share this code with anyone. If you did not request it, you can ignore this email.')],
      text: [`Hi ${who(name)},`, '', 'Enter this code in RankDesk to verify your email address and finish setting up your account.', `Your RankDesk verification code is: ${t(otp)}`, 'It is valid for 10 minutes.', '', 'Never share this code with anyone. If you did not request it, you can ignore this email.'],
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

  // Sent to the account's own address when "Continue with Google" is linked to an existing, verified account (routes/auth.js /google).
  googleLinked: (name) => ({
    subject: 'RankDesk — Google sign-in linked to your account',
    ...render({
      pre: 'A Google account can now sign in to your RankDesk account.',
      title: 'Google sign-in linked',
      body: [para(h`Hi ${who(name)}, a Google account was just linked to your RankDesk account, so you can now sign in with Google as well as with your password.`)],
      after: small(`If this was not you, reset your password now and write to ${SUPPORT_EMAIL}.`),
      text: [`Hi ${who(name)},`, '', 'A Google account was just linked to your RankDesk account, so you can now sign in with Google as well as with your password.', '', `If this was not you, reset your password now and write to ${SUPPORT_EMAIL}.`],
      cta: { label: 'Reset password', url: `${base()}/forgot-password` },
    }),
  }),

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
        panel(rows([['Exam', t(examName)], ['When', at]]))],
      text: [`Hi ${who(name)},`, '', 'Your scheduled test is coming up.', `${t(examName)}: ${at}`],
      cta: { label: 'Open RankDesk', url: `${base()}/dashboard` },
    }),
  }); },

  welcome: (name, referralCode) => ({
    subject: 'Welcome to RankDesk',
    ...render({
      pre: 'Your email is verified and your account is ready. Your free mock tests are waiting in your dashboard.',
      title: 'Welcome to RankDesk',
      body: [para(h`Hi ${who(name)}, your account is ready, with free mock tests added to it. Your email is verified. Pick an exam, take an AI-generated practice paper, then review your answers afterwards.`),
        referralCode ? box(h`<div class="i2" style="font:400 14px/20px ${raw(FONT)};color:${raw(INK2)};">Your referral code</div><div class="bl" style="font:800 26px/34px ${raw(MONO)};letter-spacing:3px;color:${raw(BLUE)};padding-top:2px;">${t(referralCode)}</div>`) : '',
        ...(referralCode ? [small(REFERRAL)] : [])],
      text: [`Hi ${who(name)},`, '', 'Your email is verified and your account is ready, with free mock tests added to it. Pick an exam, take an AI-generated practice paper, then review your answers afterwards.', ...(referralCode ? ['', `Your referral code: ${t(referralCode)}`, REFERRAL] : [])],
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
        // The headline number is ink, not red/green: the app does not grade a student's result with colour either.
        panel(h`<div style="padding:16px 0 8px;text-align:center;"><div class="i2" style="font:600 13px/18px ${raw(FONT)};color:${raw(INK2)};letter-spacing:.06em;text-transform:uppercase;">Percentage</div><div class="i1" style="font:800 48px/56px ${raw(FONT)};color:${raw(INK)};">${t(percentage)}%</div></div>${rows([['Exam', t(examName)], ['Score', t(score)]], true)}`)],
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
        panel(rows([[`${doc} no.`, t(invoice.number)], ['Date', date], ['Plan', t(invoice.description)], ['Tests added', t(invoice.testsAdded)], ['Valid till', t(invoice.validTill)], ['Payment ID', t(invoice.paymentId)],
          ...(taxed ? [['Subtotal', `₹${t(invoice.amount)}`], [gstLabel, `₹${t(invoice.gst)}`]] : []), ['Total paid', `₹${t(invoice.total)}`, true]]))],
      after: small(`Keep this email as your payment receipt. For help, write to ${SUPPORT_EMAIL}.`),
      text: [`Hi ${who(name)},`, '', `Payment confirmed. Your ${doc.toLowerCase()}:`, `${doc} no.: ${t(invoice.number)}`, `Date: ${date}`, `Plan: ${t(invoice.description)}`, `Tests added: ${t(invoice.testsAdded)}`, `Valid till: ${t(invoice.validTill)}`,
        ...(taxed ? [`Subtotal: ₹${t(invoice.amount)}`, `${gstLabel}: ₹${t(invoice.gst)}`] : []), `Total paid: ₹${t(invoice.total)}`, `Payment ID: ${t(invoice.paymentId)}`, '', `Keep this email as your payment receipt. For help, write to ${SUPPORT_EMAIL}.`],
      cta: { label: 'Open RankDesk', url: `${base()}/dashboard` },
      alt: { label: `View or download your ${dl}`, url: invoice.razorpayInvoiceUrl },
    }),
  }); },
};

module.exports = { sendMail, mailStatus, redactSecrets, emailTemplates, render }; // render: exported for tests
