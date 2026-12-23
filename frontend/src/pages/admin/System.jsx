import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { adminAPI } from '../../api';
import toast from 'react-hot-toast';

// System page (docs/admin-portal.md §4.4, diagnostics half). Every check is a button, never on load: the mail check opens
// an SMTP connection and the push check does a real Google token exchange. The server returns booleans and Google's own
// error text, never credentials or device tokens, and this page shows exactly that.
const errMsg = (e) => e.response?.data?.error || e.message || 'Request failed';
// ok: true = fine, false = needs fixing, null = not checked (a neutral "Skipped", never styled as a failure).
const Row = ({ ok, label, hint }) => (
  <div className="flex gap-8 mb-4" style={{ alignItems: 'baseline', flexWrap: 'nowrap' }}>
    <span className={`badge ${ok === true ? 'badge-green' : ok === false ? 'badge-red' : 'badge-gray'}`} style={{ minWidth: 60, justifyContent: 'center', flexShrink: 0 }}>{ok === true ? 'OK' : ok === false ? 'FIX' : 'Skipped'}</span>
    <span className="text-sm" style={{ minWidth: 0, overflowWrap: 'anywhere' }}><b>{label}</b>{hint ? <span className="text-muted"> — {hint}</span> : null}</span>
  </div>
);

function PushCard() {
  const [st, setSt] = useState(null); const [test, setTest] = useState(null); const [busy, setBusy] = useState('');
  const run = async (kind) => {
    setBusy(kind);
    try {
      if (kind === 'status') { setSt((await adminAPI.pushStatus()).data); setTest(null); }
      else {
        const r = (await adminAPI.pushTest()).data;
        // Nothing was sent: ask the status endpoint why, so "no device" is never blamed when the server has no push credentials at all.
        if (!r.sent) { try { setSt((await adminAPI.pushStatus()).data); } catch { /* the test result below still shows */ } }
        setTest(r);
      }
    } catch (e) { toast.error(errMsg(e)); }
    setBusy('');
  };
  const total = st?.device_tokens?.total, mine = st?.device_tokens?.mine;
  const missing = st ? [!st.project_id_set && 'FCM_PROJECT_ID', !st.client_email_set && 'FCM_CLIENT_EMAIL', !st.private_key_set && 'FCM_PRIVATE_KEY'].filter(Boolean) : [];
  // Either endpoint can say it: the test answers skipped, the status answers configured: false.
  const notConfigured = !!test && (test.skipped === 'not_configured' || st?.configured === false);
  return (
    <div className="card mb-16">
      <div className="bold mb-4">Push notifications</div>
      <div className="text-muted text-sm mb-12">Why a broadcast shows in the app but not on the phone. Check first, then send a test to your own devices.</div>
      <div className="flex gap-8 mb-12" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn-secondary btn-sm" onClick={() => run('status')} disabled={!!busy}>{busy === 'status' ? 'Checking...' : 'Check push'}</button>
        <button className="btn btn-primary btn-sm" onClick={() => run('test')} disabled={!!busy}>{busy === 'test' ? 'Sending...' : 'Send test push to my devices'}</button>
      </div>
      {st && <>
        <Row ok={missing.length === 0} label="FCM env vars" hint={missing.length ? `missing: ${missing.join(', ')}. Set them on the backend service and restart` : 'all three set'} />
        <Row ok={st.private_key_set ? st.private_key_pem_ok : null} label="FCM_PRIVATE_KEY looks like a PEM key" hint={!st.private_key_set ? 'not checked, FCM_PRIVATE_KEY is not set' : st.private_key_pem_ok === false ? 'it is not (or its newlines collapsed). Paste the service-account JSON key, not google-services.json' : undefined} />
        <Row ok={st.token_exchange === 'ok' ? true : st.token_exchange === 'failed' ? false : null} label="Google accepts the credentials" hint={st.token_exchange === 'skipped' ? 'not checked, push is not configured yet' : st.error} />
        <Row ok={total > 0} label={`Devices registered: ${total ?? '?'} (yours: ${mine ?? '?'})`} hint={total === 0 ? 'no phone has registered a token. Needs the device_tokens table, a push-enabled APK, notification permission allowed, and a login on the phone' : mine === 0 ? 'none on your account, so the test below sends nothing' : undefined} />
      </>}
      {test && (
        <div className="text-sm mt-12">
          <div><b>Test result:</b> {test.devices} device(s), {test.sent ?? 0} sent{test.pruned?.length ? `, ${test.pruned.length} dead token(s) removed` : ''}</div>
          {notConfigured && <div className="mt-4" role="alert"><b>Push is not configured on the server.</b> Nothing can be sent until {missing.length ? missing.join(', ') : 'the FCM settings'} {missing.length === 1 ? 'is' : 'are'} set on the backend service and it is restarted.</div>}
          {!notConfigured && test.skipped && <div className="text-muted">Skipped: {test.skipped === 'not_configured' ? 'push is not configured on the server' : test.skipped}</div>}
          {!notConfigured && test.hint && <div className="text-muted">{test.hint}</div>}
          {(test.failed || []).map((f, i) => <div key={i} className="text-muted">Failed: {f.status} {f.error}</div>)}
          {test.sent > 0 && <div className="text-muted">If the phone shows nothing, check the app's notification permission and that the app is not force-stopped.</div>}
        </div>
      )}
    </div>
  );
}

// Label per emailTemplates key (backend/routes/misc.js TEST_MAILS). The mail goes to TEST_MAIL_TO if set, else the actor's own email; never from the request.
const TEST_MAILS = [['otp', 'Verify email (OTP)'], ['invoice', 'Payment receipt / invoice'], ['resetPassword', 'Reset password'], ['accountDeleted', 'Account deleted'], ['googleLinked', 'Google sign-in linked'], ['passwordChanged', 'Password changed']];
const TEST_MAIL_WHY = { not_configured: 'mail is not configured on the server (EMAIL_USER / EMAIL_PASS)', send_failed: 'the mail server refused it or did not answer within 10 s, use Check mail to see why', rate_limited: 'limit reached, try again in an hour', bad_test_mail_to: 'TEST_MAIL_TO is set on the server but is not a single valid email address, so nothing was sent' };

function MailCard() {
  const [st, setSt] = useState(null); const [busy, setBusy] = useState(false);
  const [tpl, setTpl] = useState(TEST_MAILS[0][0]); const [sending, setSending] = useState(false); const [msg, setMsg] = useState('');
  const sendTest = async () => {
    setSending(true); setMsg('');
    try { const r = (await adminAPI.testMail(tpl)).data; setMsg(r.sent ? `Sent to ${r.to || 'your admin email'}` : `Not sent: ${TEST_MAIL_WHY[r.reason] || r.reason || 'unknown reason'}`); }
    catch (e) { const d = e.response?.data; setMsg(`Not sent: ${TEST_MAIL_WHY[d?.reason] || errMsg(e)}`); }
    setSending(false);
  };
  const run = async () => { setBusy(true); try { setSt((await adminAPI.mailStatus()).data); } catch (e) { toast.error(errMsg(e)); } setBusy(false); };
  return (
    <div className="card mb-16">
      <div className="bold mb-4">Email</div>
      <div className="text-muted text-sm mb-12">Why a verification code or password-reset mail did not arrive. The check opens a real SMTP connection (up to 10 s).</div>
      <button className="btn btn-secondary btn-sm mb-12" onClick={run} disabled={busy}>{busy ? 'Checking...' : 'Check mail'}</button>
      <div className="text-muted text-sm mb-4">Send test mail: a sample copy of an email, with made-up data, sent only to your own admin address.</div>
      <div className="flex gap-8 mb-4" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="input select" style={{ width: 'auto' }} aria-label="Email template" value={tpl} onChange={e => { setTpl(e.target.value); setMsg(''); }} disabled={sending}>
          {TEST_MAILS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <button className="btn btn-primary btn-sm" onClick={sendTest} disabled={sending}>{sending ? 'Sending...' : 'Send test mail'}</button>
      </div>
      <div className="text-sm mb-12" role="status" aria-live="polite" style={{ minHeight: 20 }}>{msg}</div>
      {st && <>
        <Row ok={st.user_set && st.pass_set} label="EMAIL_USER and EMAIL_PASS" hint={st.configured ? undefined : `missing: ${[!st.user_set && 'EMAIL_USER', !st.pass_set && 'EMAIL_PASS'].filter(Boolean).join(', ')}`} />
        <Row ok={st.from_set ? true : null} label="EMAIL_FROM" hint={st.from_set ? undefined : 'not set (optional)'} />
        <Row ok={st.smtp_login === 'ok' ? true : st.smtp_login === 'failed' ? false : null} label={`SMTP login (${st.host}:${st.port})`} hint={st.smtp_login === 'skipped' ? 'not checked, mail is not configured yet' : st.error} />
      </>}
    </div>
  );
}

export default function AdminSystem() {
  const { health } = useOutletContext() || {};
  return (
    <div style={{ maxWidth: 720 }}>
      <div className="card mb-16">
        <div className="bold mb-4">API and database</div>
        {health === null || health === undefined ? <div className="text-muted text-sm">Loading...</div>
          : health === false ? <div className="text-muted text-sm">The health endpoint could not be reached.</div>
          : <div className="text-sm">API <b>{health.status}</b> · database <b>{health.db ?? 'not reported'}</b> · environment <b>{health.app_env || health.env || 'not reported'}</b>{health.uptime_s != null ? <> · up {Math.floor(health.uptime_s / 3600)}h {Math.floor((health.uptime_s % 3600) / 60)}m</> : null}</div>}
      </div>
      <PushCard />
      <MailCard />
      <div className="text-muted text-sm">AI quota and API traffic will appear here later.</div>
    </div>
  );
}
