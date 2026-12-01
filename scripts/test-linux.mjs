import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { OneOffCharges } from '../linux/one-off-charge.mjs';

const root = process.cwd();
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'octopus-foxess-test-'));
const stateRoot = path.join(temporaryRoot, 'state');
const accessKeyFile = path.join(temporaryRoot, 'access.key');
const port = 18_000 + Math.floor(Math.random() * 10_000);
const accessKey = 'test-access-key';
const [installerSource, uninstallerSource, updaterSource, stylesSource, markupSource, appSource, linuxBuildSource, traySource, dashboardLauncherSource, pagesWorkflow, releaseWorkflow] = await Promise.all([
  readFile(path.join(root, 'linux', 'install.sh'), 'utf8'),
  readFile(path.join(root, 'linux', 'uninstall.sh'), 'utf8'),
  readFile(path.join(root, 'linux', 'update.sh'), 'utf8'),
  readFile(path.join(root, 'src', 'styles.css'), 'utf8'),
  readFile(path.join(root, 'src', 'index.html'), 'utf8'),
  readFile(path.join(root, 'src', 'app.js'), 'utf8'),
  readFile(path.join(root, 'scripts', 'build-linux.mjs'), 'utf8'),
  readFile(path.join(root, 'linux', 'tray.py'), 'utf8'),
  readFile(path.join(root, 'linux', 'open-dashboard.sh'), 'utf8'),
  readFile(path.join(root, '.github', 'workflows', 'pages.yml'), 'utf8'),
  readFile(path.join(root, '.github', 'workflows', 'release.yml'), 'utf8')
]);

assert.match(installerSource, /systemctl enable octopus-foxess\.service octopus-foxess-worker\.service octopus-foxess-inhibit\.service/);
assert.match(installerSource, /systemctl restart octopus-foxess\.service octopus-foxess-worker\.service octopus-foxess-inhibit\.service/);
assert.match(installerSource, /octopus-foxess-inhibit\.service/);
assert.match(installerSource, /ExecStart=\/usr\/bin\/systemd-inhibit --what=sleep:idle/);
assert.match(installerSource, /ExecStart=\/usr\/bin\/chromium --headless=new/);
assert.match(installerSource, /releases\/latest\/download/);
assert.match(installerSource, /\(umask 077 && printf/);
assert.match(installerSource, /chmod -R u=rwX,go=rX "\$RELEASE_ROOT"/);
assert.doesNotMatch(installerSource, /install -m 0755 .*octopus-foxess-settings/);
assert.match(installerSource, /octopus-foxess-dashboard/);
assert.match(installerSource, /octopus-foxess-tray/);
assert.match(installerSource, /install -m 0755 "\$RELEASE_ROOT\/update\.sh" \/usr\/local\/sbin\/octopus-foxess-update/);
assert.match(installerSource, /gir1\.2-ayatanaappindicator3-0\.1 pkexec/);
assert.match(installerSource, /pkill -u "\$DESKTOP_UID" -f 'octopus-foxess-tray'/);
assert.match(installerSource, /gir1\.2-ayatanaappindicator3-0\.1/);
assert.doesNotMatch(installerSource, /Desktop\/Octopus FoxESS Dashboard\.desktop/);
assert.match(installerSource, /OCTOPUS_ACCESS_KEY_FILE=\$ACCESS_KEY_FILE/);
assert.match(uninstallerSource, /systemctl disable --now octopus-foxess-inhibit\.service octopus-foxess-worker\.service octopus-foxess\.service/);
assert.match(uninstallerSource, /usr\/share\/applications\/octopus-foxess\.desktop/);
assert.match(uninstallerSource, /etc\/xdg\/autostart\/octopus-foxess-tray\.desktop/);
assert.match(uninstallerSource, /usr\/local\/sbin\/octopus-foxess-update/);
assert.match(updaterSource, /PKEXEC_UID/);
assert.match(updaterSource, /export SUDO_USER="\$DESKTOP_ACCOUNT"/);
assert.match(updaterSource, /raw\.githubusercontent\.com\/samuelkcc\/octopus-foxess-smart-charging\/main\/linux\/install\.sh/);
assert.match(updaterSource, /curl --proto '=https' --tlsv1\.2 -fsSL/);
assert.match(stylesSource, /@media \(max-width: 600px\)/);
assert.match(stylesSource, /font-size: 16px/);
assert.match(stylesSource, /\.fox-live-settings-heading > div \{ flex: 1 1 12rem/);
assert.match(stylesSource, /\.energy-flow-grid/);
assert.match(stylesSource, /\.dashboard-column-primary \{ order: -1; \}/);
assert.match(stylesSource, /@media \(max-width: 1100px\)/, 'The two-column dashboard must stack before either tariff chart becomes too narrow');
assert.match(stylesSource, /\.tariff-chart-panel \{[^}]*overflow: hidden/, 'Each chart panel must contain its canvas');
assert.match(stylesSource, /\.tariff-chart-frame canvas \{[^}]*width: 100% !important/, 'Chart canvases must resize to their current column');
assert.match(markupSource, /no Google Apps Script/);
assert.match(markupSource, /Dashboard Access Code/);
assert.match(markupSource, /Mobile \/ LAN dashboard client/);
assert.match(markupSource, /Home Energy Protection/);
assert.match(markupSource, /Dynamic Charge Schedule/);
assert.match(markupSource, /Remove Access Code/);
assert.match(markupSource, /id="live-ws-policy"/);
assert.match(markupSource, /value="on-demand">Live WS on demand/);
assert.match(markupSource, /value="always">Always Live WS \(REST fallback\)/);
assert.match(markupSource, /value="rest">Official REST only/);
assert.equal((markupSource.match(/>☰ Menu<\/button>/g) || []).length, 1, 'The dashboard must show one Menu button');
assert.match(markupSource, /id="section-smart-discharging"/, 'Smart Discharging must be a separate dashboard block');
assert.match(markupSource, /id="toggle-weekly-discharge"/, 'Smart Discharging must support a scheduled rule');
assert.match(markupSource, /id="toggle-discharge-pause-dispatch" checked/, 'Smart Dispatch protection must default on');
assert.match(markupSource, /id="toggle-discharge-overrides-charge" checked/, 'Forced Charge conflict protection must default on');
assert.match(markupSource, /id="show-section-intelligentOctopus"/);
assert.match(markupSource, /id="show-section-foxessMode"/);
assert.match(markupSource, /id="show-section-deviceSettings"/);
assert.match(markupSource, /id="show-section-smartCharging"/);
assert.match(markupSource, /id="show-section-smartDischarging"/);
assert.doesNotMatch(markupSource, /mini-viewer-hud|Status HUD/, 'Mini HUD markup must be removed');
assert.doesNotMatch(appSource, /toggleMiniViewer|updateMiniViewer/, 'Mini HUD code must be removed');
assert.doesNotMatch(markupSource, /📊 Live Telemetry/, 'The top energy overview replaces the duplicated telemetry panel');
assert.match(markupSource, /Home Energy Protection[\s\S]*?fox-live-source-badge[\s\S]*?Intelligent Octopus Go/, 'The Live WS source must stay in the top protection overview');
assert.match(markupSource, /Octopus and FoxESS credentials stay managed by the Pi service/);
assert.match(markupSource, /class="input-group pi-config-only"/);
assert.match(markupSource, /id="octopus-account-toggle"/);
assert.match(markupSource, /rel="apple-touch-icon"/);
assert.match(markupSource, /rel="manifest"/);
const releaseVersion = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
const releaseTag = `v${releaseVersion}`;
assert.ok(markupSource.includes(`styles.css?v=${releaseVersion}`));
assert.ok(markupSource.includes(`app.js?v=${releaseVersion}`));
assert.ok(markupSource.includes(`Build ${releaseTag}`));
assert.match(stylesSource, /\.linux-runtime \.pi-config-only \{ display: none !important; \}/);
assert.match(stylesSource, /\.account-number-row \.account-secret-control \.val \{ max-width: none; white-space: nowrap/);
assert.match(appSource, /LINUX_OCTOPUS_ENDPOINT = '\/api\/octopus'/);
assert.match(appSource, /LINUX_DISPATCH_SNAPSHOT_ENDPOINT = '\/api\/dispatch-snapshot'/);
assert.match(appSource, /workerOnlyQuery = window\.linuxRuntime && window\.linuxRole === 'worker'[\s\S]*?shouldFetchDispatches = !window\.linuxRuntime \|\| workerOnlyQuery/, 'Only the worker may query Octopus plannedDispatches on Raspberry Pi');
assert.match(appSource, /await publishLinuxDispatchSnapshot\(dispatches, dispatchEnabled \? 'syncing' : 'disabled'\)/, 'A new worker dispatch revision must be published before FoxESS synchronization');
assert.match(appSource, /'X-Octopus-Worker': '1'/, 'Worker-only requests must not depend on a Referer that the Pi server suppresses');
assert.match(appSource, /await publishLinuxDispatchSnapshot\([\s\S]*?isAutoDispatch \? 'confirmed' : 'disabled'/, 'The worker must publish only a REST-confirmed scheduler result');
assert.match(appSource, /startLinuxDispatchSnapshotPoll/, 'Dashboards must follow the worker dispatch snapshot promptly');
assert.match(appSource, /LINUX_FOX_LIVE_ENDPOINT = '\/api\/foxess\/live'/);
assert.match(appSource, /startLinuxLiveTelemetryPoll/);
assert.match(appSource, /octopusFoxessDashboardAccessCode/);
assert.match(appSource, /localStorage\.setItem\(LINUX_ACCESS_STORAGE_KEY, key\)/);
assert.match(appSource, /function removeSavedAccessCode/);
assert.match(appSource, /function renderProtectionOverview/);
assert.match(appSource, /function formatTelemetryNumber/);
assert.match(appSource, /async function updateLinuxLiveDemand/);
assert.match(appSource, /const credentials = window\.linuxRuntime\s*\?\s*activeCredentials/);
assert.match(appSource, /OPEN DASHBOARD/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /function getClientState\(state\)/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /function isLiveWsEnabled\(state/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /api: credentials\.api \? 'pi-managed' : ''/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /Service credentials can only be changed from the Raspberry Pi Settings app/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /async function proxyOctopusRequest/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /createHash\('md5'\)/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /FoxessLiveTelemetry/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /\/api\/foxess\/live\/test/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /\/api\/service-status/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /\/api\/native-config/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /\/api\/live-demand/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /\/api\/dispatch-snapshot/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /Stale Smart Dispatch synchronization result/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /octopusTokenCache[\s\S]*?expiresAt: Date\.now\(\) \+ 10 \* 60_000/, 'The Pi proxy must reuse Octopus tokens instead of authenticating on every worker poll');
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /lanAccessRequired/);
assert.match(await readFile(path.join(root, 'linux', 'server.mjs'), 'utf8'), /'Cache-Control': 'no-cache'/);
assert.match(linuxBuildSource, /octopus-foxess\.desktop/);
assert.match(linuxBuildSource, /octopus-foxess-tray\.desktop/);
assert.match(linuxBuildSource, /open-dashboard\.sh/);
assert.match(linuxBuildSource, /tray\.py/);
assert.match(linuxBuildSource, /update\.sh/);
assert.match(linuxBuildSource, /octopus-foxess\.svg/);
assert.match(linuxBuildSource, /packageRoot, 'web', 'octopus-foxess\.svg'/);
assert.match(linuxBuildSource, /site\.webmanifest/);
assert.match(linuxBuildSource, /packageRoot, 'web', 'icons'/);
assert.match(linuxBuildSource, /foxess-signature\.wasm/);
assert.match(linuxBuildSource, /node_modules', 'ws'/);
assert.match(traySource, /AyatanaAppIndicator3/);
assert.match(traySource, /set_icon_theme_path\(ICON_ROOT\)/);
assert.doesNotMatch(traySource, /ICONS = \{[\s\S]*scalable\/apps/);
assert.match(installerSource, /gtk-update-icon-cache/);
assert.match(traySource, /Octopus API/);
assert.match(traySource, /FoxESS REST/);
assert.match(traySource, /FoxESS Live WS/);
assert.match(traySource, /live\.get\("state"\) in \("connected", "live"\)/);
assert.match(traySource, /LAN access code/);
assert.match(traySource, /Require Dashboard Access Code/);
assert.match(traySource, /Octopus account/);
assert.match(traySource, /FoxESS web-login email/);
assert.match(traySource, /Save & Test Live WS/);
assert.match(traySource, /Enable FoxESS Live WS telemetry/);
assert.match(traySource, /Update Raspberry Pi Edition/);
assert.match(traySource, /\[PKEXEC_COMMAND, UPDATE_COMMAND\]/);
assert.match(traySource, /timeout=900/);
assert.match(traySource, /set_default_size\(980, 620\)/);
assert.match(traySource, /Gtk\.Revealer/);
assert.doesNotMatch(traySource, /Gtk\.ScrolledWindow/);
assert.doesNotMatch(traySource, /Gtk\.ComboBoxText/);
assert.match(traySource, /run_in_background/);
assert.match(traySource, /On-demand standby · official REST active/);
assert.doesNotMatch(traySource, /Integration Settings/);
assert.match(dashboardLauncherSource, /\?client=1/);
assert.match(dashboardLauncherSource, /octopus-foxess-dashboard/);
assert.match(pagesWorkflow, /npm ci[\s\S]*npm run check/);
assert.match(pagesWorkflow, /npm run build:pages/);
const pagesBuilder=await readFile(path.join(root,'scripts/build-pages.mjs'),'utf8');
assert.match(pagesBuilder, /src\/site\.webmanifest/);
assert.match(pagesBuilder, /src\/icons/);
assert.match(releaseWorkflow, /npm ci[\s\S]*npm run check/);

await mkdir(stateRoot);
await writeFile(accessKeyFile, `${accessKey}\n`, { mode: 0o600 });

const child = spawn(process.execPath, [path.join(root, 'linux', 'server.mjs')], {
  env: {
    ...process.env,
    OCTOPUS_HOST: '127.0.0.1',
    OCTOPUS_PORT: String(port),
    OCTOPUS_STATE_DIR: stateRoot,
    OCTOPUS_ACCESS_KEY_FILE: accessKeyFile,
    OCTOPUS_WEB_ROOT: path.join(root, 'src')
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

let stderr = '';
child.stderr.on('data', chunk => { stderr += chunk; });

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Linux server did not start: ${stderr}`);
}

try {
  await waitForServer();

  const runtime = await fetch(`http://127.0.0.1:${port}/api/runtime?worker=1`).then(response => response.json());
  assert.equal(runtime.mode, 'linux');
  assert.equal(runtime.role, 'worker');
  assert.equal(runtime.authRequired, false);
  assert.equal(runtime.accessRequired, true);
  assert.ok(Array.isArray(runtime.lanUrls));

  const clientRuntime = await fetch(`http://127.0.0.1:${port}/api/runtime?client=1`).then(response => response.json());
  assert.equal(clientRuntime.role, 'dashboard');
  assert.equal(clientRuntime.authRequired, true);
  assert.equal(clientRuntime.localConfiguration, false);
  const rejectedLocalClient = await fetch(`http://127.0.0.1:${port}/api/auth`, {
    method: 'POST',
    headers: { Referer: `http://127.0.0.1:${port}/?client=1` }
  });
  assert.equal(rejectedLocalClient.status, 401);
  const acceptedLocalClient = await fetch(`http://127.0.0.1:${port}/api/auth`, {
    method: 'POST',
    headers: {
      Referer: `http://127.0.0.1:${port}/?client=1`,
      'X-Octopus-Access-Key': accessKey
    }
  });
  assert.equal(acceptedLocalClient.status, 204);

  const oneOffUrl = `http://127.0.0.1:${port}/api/one-off-charge`;
  const oneOffHeaders = {
    Referer: `http://127.0.0.1:${port}/?client=1`,
    'X-Octopus-Access-Key': accessKey, 'Content-Type': 'application/json'
  };
  const start = Math.floor(Date.now() / 86400000) * 86400 + 129600, end = start + 3600;
  const saveOneOff = (update, headers = oneOffHeaders) => fetch(oneOffUrl, {
    method: 'POST', headers, body: JSON.stringify(update)
  });
  assert.equal(runtime.oneOffCharge, true);
  assert.equal((await fetch(oneOffUrl, { headers: { Referer: oneOffHeaders.Referer } })).status, 401);
  assert.equal((await saveOneOff({ action: 'add', start, end }, { ...oneOffHeaders, Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await saveOneOff({ action: 'track', revision: 0 })).status, 403);
  const bookings = await Promise.all([
    saveOneOff({ action: 'add', start, end }),
    saveOneOff({ action: 'add', start, end })
  ]);
  assert.deepEqual(bookings.map(response => response.status).sort(), [200, 409]);
  const reloadedOneOff = new OneOffCharges(path.join(stateRoot, 'one-off-charge.json'));
  assert.deepEqual((await reloadedOneOff.read(start)).slots, [{ start, end }]);
  assert.deepEqual((await reloadedOneOff.read(end)).slots, []);
  assert.equal((await saveOneOff({ action: 'cancel', start, end })).status, 200);
  assert.deepEqual((await reloadedOneOff.read(start)).slots, []);

  const currentAccessKey = await fetch(`http://127.0.0.1:${port}/api/access-key`).then(response => response.json());
  assert.equal(currentAccessKey.accessKey, accessKey);
  const changedAccessKey = 'new-lan-access-code';
  const accessKeyResponse = await fetch(`http://127.0.0.1:${port}/api/access-key`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessKey: changedAccessKey })
  });
  assert.equal(accessKeyResponse.status, 200);
  assert.equal((await readFile(accessKeyFile, 'utf8')).trim(), changedAccessKey);
  const invalidAccessKeyResponse = await fetch(`http://127.0.0.1:${port}/api/access-key`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessKey: 'short' })
  });
  assert.equal(invalidAccessKeyResponse.status, 400);

  const credentials = {
    acc: 'A-TEST',
    api: 'sk_live_test',
    foxSN: 'SN-TEST',
    foxToken: 'fox-test',
    foxLiveMode: 'live-ws',
    foxWebUsername: '',
    foxWebPassword: '',
    gasUrl: '/api/foxess'
  };
  const automationResponse = await fetch(`http://127.0.0.1:${port}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ automations: { dispatchCheck: true } })
  });
  assert.equal(automationResponse.status, 200);

  const nativeSaveResponse = await fetch(`http://127.0.0.1:${port}/api/native-config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accessRequired: true,
      accessKey: changedAccessKey,
      liveWsEnabled: true,
      credentials
    })
  });
  assert.equal(nativeSaveResponse.status, 200);

  const rejectedLiveDemand = await fetch(`http://127.0.0.1:${port}/api/live-demand`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active: true, startsAt: '2026-07-29T11:00:00.000Z', endsAt: '2026-07-29T12:00:00.000Z' })
  });
  assert.equal(rejectedLiveDemand.status, 403);
  const acceptedLiveDemand = await fetch(`http://127.0.0.1:${port}/api/live-demand`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Octopus-Worker': '1'
    },
    body: JSON.stringify({ active: true, startsAt: '2026-07-29T11:00:00.000Z', endsAt: '2026-07-29T12:00:00.000Z' })
  });
  assert.equal(acceptedLiveDemand.status, 200);

  const dispatchA = [
    { startDt: '2026-09-01T22:00:00.000Z', endDt: '2026-09-01T22:30:00.000Z' }
  ];
  const dispatchB = [
    { startDt: '2026-09-02T00:00:00.000Z', endDt: '2026-09-02T02:00:00.000Z' }
  ];
  const rejectedDispatchUpdate = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dispatches: dispatchA, status: 'syncing' })
  });
  assert.equal(rejectedDispatchUpdate.status, 403, 'Only the loopback worker may publish Smart Dispatch state');

  const workerHeaders = {
    'Content-Type': 'application/json',
    'X-Octopus-Worker': '1'
  };
  const syncingDispatchA = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({ dispatches: dispatchA, status: 'syncing', fetchedAt: '2026-09-01T20:00:00.000Z' })
  });
  assert.equal(syncingDispatchA.status, 200);
  const dispatchAState = await syncingDispatchA.json();
  assert.equal(dispatchAState.status, 'syncing');
  assert.deepEqual(dispatchAState.dispatches, dispatchA);

  const unauthorizedDispatchRead = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    headers: { Referer: `http://127.0.0.1:${port}/?client=1` }
  });
  assert.equal(unauthorizedDispatchRead.status, 401);
  const authorizedDispatchA = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    headers: {
      Referer: `http://127.0.0.1:${port}/?client=1`,
      'X-Octopus-Access-Key': changedAccessKey
    }
  }).then(response => response.json());
  assert.equal(authorizedDispatchA.status, 'syncing');
  assert.equal(authorizedDispatchA.fetchedAt, '2026-09-01T20:00:00.000Z');

  const syncingDispatchB = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({ dispatches: dispatchB, status: 'syncing' })
  });
  assert.equal(syncingDispatchB.status, 200);
  const staleDispatchAConfirmation = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({ dispatches: dispatchA, status: 'confirmed', scheduleFingerprint: 'schedule-a' })
  });
  assert.equal(staleDispatchAConfirmation.status, 409, 'A stale FoxESS confirmation must not replace a newer Octopus revision');
  const confirmedDispatchB = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({ dispatches: dispatchB, status: 'confirmed', scheduleFingerprint: 'schedule-b' })
  });
  assert.equal(confirmedDispatchB.status, 200);
  const confirmedDispatchState = await confirmedDispatchB.json();
  assert.equal(confirmedDispatchState.status, 'confirmed');
  assert.equal(confirmedDispatchState.scheduleFingerprint, 'schedule-b');
  assert.ok(confirmedDispatchState.confirmedAt);

  const partialPlan = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({ dispatches: dispatchB, status: 'partial', dayPlan: {
      endsAt: Date.parse('2026-09-03T00:00Z'), backupUnavailable: false, rows: [
        { start: 330, end: 1410, mode: 'SelfUse', state: 'confirmed', extra: 'Discard this field' },
        { start: 1410, end: 1440, mode: 'ForceCharge', state: 'queued', after: 'Backup' }
      ]
    } })
  });
  assert.equal(partialPlan.status, 200);
  const partialState = await partialPlan.json();
  assert.equal(partialState.confirmedAt, null);
  assert.deepEqual(partialState.dayPlan.rows.map(({mode, state, after}) => [mode,state,after]),
    [['SelfUse','confirmed',null],['ForceCharge','queued','Backup']]);
  assert(!Object.hasOwn(partialState.dayPlan.rows[0], 'extra'));

  const invalidDispatchUpdate = await fetch(`http://127.0.0.1:${port}/api/dispatch-snapshot`, {
    method: 'POST',
    headers: workerHeaders,
    body: JSON.stringify({
      dispatches: [{ startDt: 'invalid', endDt: 'also-invalid' }],
      status: 'syncing'
    })
  });
  assert.equal(invalidDispatchUpdate.status, 400);

  const nativeConfig = await fetch(`http://127.0.0.1:${port}/api/native-config`).then(response => response.json());
  assert.equal(nativeConfig.accessRequired, true);
  assert.equal(nativeConfig.accessKey, changedAccessKey);
  assert.equal(nativeConfig.liveWsEnabled, true);
  assert.equal(nativeConfig.liveWsPolicy, 'on-demand');
  assert.deepEqual(nativeConfig.credentials, credentials);

  const workerState = await fetch(`http://127.0.0.1:${port}/api/config`, {
    headers: { Referer: `http://127.0.0.1:${port}/?worker=1` }
  }).then(response => response.json());
  assert.equal(workerState.credentials.api, 'pi-managed');
  assert.equal(workerState.credentials.foxToken, 'pi-managed');
  assert.equal(workerState.automations.dispatchCheck, true);
  assert.equal(workerState.liveWsDemandActive, true);
  assert.equal(workerState.liveWsEnabled, true);
  assert.equal(workerState.liveWsPolicy, 'on-demand');
  assert.equal(workerState.liveWsOnDemand, true);
  assert.equal(typeof workerState.revision, 'number');

  const alwaysLiveResponse = await fetch(`http://127.0.0.1:${port}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ liveWsPolicy: 'always' })
  });
  assert.equal(alwaysLiveResponse.status, 200);
  const alwaysLiveState = await fetch(`http://127.0.0.1:${port}/api/config`, {
    headers: { Referer: `http://127.0.0.1:${port}/?worker=1` }
  }).then(response => response.json());
  assert.equal(alwaysLiveState.liveWsPolicy, 'always');
  assert.equal(alwaysLiveState.liveWsOnDemand, false);
  const invalidLivePolicyResponse = await fetch(`http://127.0.0.1:${port}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ liveWsPolicy: 'sometimes' })
  });
  assert.equal(invalidLivePolicyResponse.status, 400);
  const legacyOnDemandResponse = await fetch(`http://127.0.0.1:${port}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ liveWsOnDemand: true })
  });
  assert.equal(legacyOnDemandResponse.status, 200);

  const clientState = await fetch(`http://127.0.0.1:${port}/api/config`, {
    headers: {
      Referer: `http://127.0.0.1:${port}/?client=1`,
      'X-Octopus-Access-Key': changedAccessKey
    }
  }).then(response => response.json());
  assert.equal(clientState.credentials.api, 'pi-managed');
  assert.equal(clientState.credentials.foxToken, 'pi-managed');
  assert.equal(clientState.liveWsEnabled, true);
  assert.equal(clientState.liveWsPolicy, 'on-demand');

  const disableLiveResponse = await fetch(`http://127.0.0.1:${port}/api/native-config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accessRequired: true,
      accessKey: changedAccessKey,
      liveWsEnabled: false,
      credentials
    })
  });
  assert.equal(disableLiveResponse.status, 200);
  const disabledLiveState = await fetch(`http://127.0.0.1:${port}/api/config`, {
    headers: { Referer: `http://127.0.0.1:${port}/?worker=1` }
  }).then(response => response.json());
  assert.equal(disabledLiveState.liveWsEnabled, false);
  assert.equal(disabledLiveState.liveWsPolicy, 'rest');
  const rejectedDisabledLivePolicy = await fetch(`http://127.0.0.1:${port}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ liveWsPolicy: 'always' })
  });
  assert.equal(rejectedDisabledLivePolicy.status, 409);
  const enableLiveResponse = await fetch(`http://127.0.0.1:${port}/api/native-config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accessRequired: true,
      accessKey: changedAccessKey,
      liveWsEnabled: true,
      credentials
    })
  });
  assert.equal(enableLiveResponse.status, 200);

  const encryptedFile = await readFile(path.join(stateRoot, 'config.enc'), 'utf8');
  assert.doesNotMatch(encryptedFile, /sk_live_test|fox-test|A-TEST/);

  const liveStatus = await fetch(`http://127.0.0.1:${port}/api/foxess/live/status`).then(response => response.json());
  assert.equal(liveStatus.mode, 'live-ws');
  assert.equal(liveStatus.source, 'rest-fallback');
  assert.equal(liveStatus.reason, 'live-credentials-empty');

  const serviceStatus = await fetch(`http://127.0.0.1:${port}/api/service-status`).then(response => response.json());
  assert.equal(serviceStatus.status, 'ok');
  assert.equal(serviceStatus.octopus.configured, true);
  assert.equal(serviceStatus.foxRest.configured, true);
  assert.equal(serviceStatus.foxLive.reason, 'live-credentials-empty');
  assert.ok(Array.isArray(serviceStatus.lanUrls));
  assert.equal(serviceStatus.accessRequired, true);

  const rejectedProxy = await fetch(`http://127.0.0.1:${port}/api/foxess`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com/op/test', body: {} })
  });
  assert.equal(rejectedProxy.status, 400);

  const passwordFreeResponse = await fetch(`http://127.0.0.1:${port}/api/native-config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accessRequired: false,
      accessKey: '',
      credentials
    })
  });
  assert.equal(passwordFreeResponse.status, 200);
  const openClientRuntime = await fetch(`http://127.0.0.1:${port}/api/runtime?client=1`)
    .then(response => response.json());
  assert.equal(openClientRuntime.accessRequired, false);
  assert.equal(openClientRuntime.authRequired, false);
  const passwordFreeAuth = await fetch(`http://127.0.0.1:${port}/api/auth`, {
    method: 'POST',
    headers: { Referer: `http://127.0.0.1:${port}/?client=1` }
  });
  assert.equal(passwordFreeAuth.status, 204);

  const page = await fetch(`http://127.0.0.1:${port}/`).then(response => response.text());
  assert.match(page, /Smart Charging Detector/);
  assert.match(page, /Mobile \/ LAN access: detecting local address/);

  console.log('Linux server, LAN access-code settings, native tray, encrypted state, launchers, proxy restriction, and static GUI checks passed.');
} finally {
  child.kill('SIGTERM');
}
