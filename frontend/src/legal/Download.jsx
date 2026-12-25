import { Link } from 'react-router-dom';
import { Download as DownloadIcon } from 'lucide-react';
import { BUSINESS as B } from './business';
import LegalPage from './LegalPage';
import { Mail } from './parts';
import { IS_NATIVE } from '../config';
import { APK, MIN_ANDROID, UNAVAILABLE_TEXT, apkReady } from './apk';

const date = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function Get() {
  if (IS_NATIVE) return <p><strong>You already have the app.</strong> Nothing to download here.</p>;
  if (!apkReady()) return <><p>{UNAVAILABLE_TEXT}</p><p><button type="button" className="lg-btn" disabled aria-disabled="true" style={{ opacity: 0.55, cursor: 'not-allowed' }}>Coming soon</button></p></>;
  return (
    <>
      <p><a className="lg-btn" href={APK.url} download="rankdesk.apk"><DownloadIcon size={18} aria-hidden="true" style={{ marginRight: 8 }} />Download APK</a></p>
      <ul>
        <li>Version: {APK.version}</li>
        <li>Size: {APK.sizeMb} MB</li>
        <li>Built on: {date(APK.builtOn)}</li>
        <li>Needs {MIN_ANDROID.name} (API {MIN_ANDROID.sdk}) or newer</li>
        <li>SHA-256: <code style={{ wordBreak: 'break-all' }}>{APK.sha256}</code></li>
      </ul>
    </>
  );
}

const sections = [
  { id: 'get', title: 'Get the app', body: <Get /> },
  {
    id: 'install', title: 'How to install',
    body: (
      <ol>
        <li>Try installing over the old app. If Android says &quot;App not installed&quot; or reports a conflict, uninstall the old {B.brand} or ParikshaPro app first and install again; you will need to sign in again.</li>
        <li>Download the file with the button above.</li>
        <li>Open the downloaded file. When Android asks, allow &quot;Install unknown apps&quot; for your browser, then go back and tap Install.</li>
        <li>Google Play Protect may say the app is unrecognised or has not been scanned. That is expected for any app installed from outside Google Play, because this one is not on Play yet. If it says the app is harmful or blocks it, stop and write to us. You can check the file as described below before you continue.</li>
        <li>Open {B.brand} and sign in with your existing account.</li>
      </ol>
    ),
  },
  {
    id: 'verify', title: 'Check the file',
    body: (
      <>
        <p>Compare the SHA-256 of your download with the one shown above. If they differ, delete the file and download it again.</p>
        <p>On Windows (PowerShell):</p>
        <pre><code>Get-FileHash .\rankdesk.apk -Algorithm SHA256</code></pre>
        <p>On Android, a file-manager or hash-checker app that shows SHA-256 works. On Linux or macOS, run <code>shasum -a 256 rankdesk.apk</code>.</p>
      </>
    ),
  },
  {
    id: 'notes', title: 'Good to know',
    body: (
      <ul>
        <li>This direct APK can show the Billing screen and take payments. A Google Play release is coming; the Play version will not show a Billing screen, so buy plans on the website (<Link to="/pricing">Pricing</Link>).</li>
        <li>If you later install {B.brand} from Google Play, its signing certificate may differ from this one. Uninstall this direct-install version first.</li>
        <li>{B.brand} is not affiliated with NTA, UPSC, SSC or any exam body.</li>
        <li>Questions are written by AI for practice and can contain errors.</li>
        {B.supportEmail && <li>Trouble installing? Write to <Mail />.</li>}
      </ul>
    ),
  },
];

export default function Download() {
  return <LegalPage title={`Download ${B.brand} for Android`} updated={false} sections={sections} />;
}
