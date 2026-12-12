let importPriceChartInst = null;
let exportPriceChartInst = null;
let globalFoxSN = "";
let lastDispatchesStr = null;
let scheduleToDelete = -1;
let globalFoxToken = "";
let globalGasUrl = "";
let globalOctopusTransport = 'direct';
const octopusRelayChecks = new Map();
let octoRefreshInterval = 300;
let octoCountdown = 300;
let foxRefreshInterval = 600;
let foxCountdown = 600;
let refreshTimerId = null;
let foxScheduleReadbackTimeoutIds = [];
let linuxConfigPollId = null;
let linuxLiveTelemetryPollId = null;
let linuxLiveTelemetryBusy = false;
let linuxDispatchSnapshotPollId = null;
let linuxDispatchSnapshotBusy = false;
let activeCredentials = null;
let pendingAutomationEvaluation = false;
let piOneOffState = null;
let piOneOffAvailable = false;
let piOneOffDispatchAt = 0;
let automationDispatchAt = 0;
let automationResumePending = false;
let automationResumeRevision = 0;
let foxWriteNeedsReadback = false;
let nextRollingScheduleAt = Infinity;
let confirmedRollingFingerprint = null;
let piOneOffAttemptAt = 0;
let piOneOffAttemptKey = null;
let piOneOffConfirmedKey = null;
let piOneOffWorkerPoll = false;

const CREDENTIAL_STORAGE_KEY = 'encryptedCredentialsV1';
const CREDENTIAL_DB_NAME = 'octopusFoxessSecureStorage';
const REQUEST_TIMEOUT_MS = 15000;
const LINUX_CONFIG_ENDPOINT = '/api/config';
const LINUX_OCTOPUS_ENDPOINT = '/api/octopus';
const LINUX_FOX_LIVE_ENDPOINT = '/api/foxess/live';
const LINUX_DISPATCH_SNAPSHOT_ENDPOINT = '/api/dispatch-snapshot';
const LINUX_ACCESS_STORAGE_KEY = 'octopusFoxessDashboardAccessCode';
const LINUX_WORKER_OCTOPUS_INTERVAL_SECONDS = 60;
// FoxESS Cloud: 1,440 calls per inverter per day, one query per second, and one
// write every two seconds. errno 40404 reports either limit.
const FOX_RATE_LIMIT_ERRNO = 40404;
const FOX_RATE_LIMIT_BACKOFF_MS = 60_000;
// Schedule retries wait tens of seconds, not seconds. A rate limit stops retries.
const FOX_WRITE_RETRY_BASE_MS = 30_000;
// One device-mode read also carries the telemetry read. The pair follows the saved
// FoxESS interval, with a 600 second floor. A forced read stays two minutes apart.
const FOX_MODE_FLOOR_MS = 600_000;
const FOX_MODE_FORCE_FLOOR_MS = 120_000;
const DASHBOARD_SECTION_VISIBILITY_KEY = 'dashboardSectionVisibilityV1';
const DASHBOARD_SECTION_IDS = {
    intelligentOctopus: 'section-intelligent-octopus',
    foxessMode: 'section-foxess-mode',
    deviceSettings: 'section-device-settings',
    smartCharging: 'section-smart-charging',
    smartDischarging: 'section-smart-discharging'
};
const DEFAULT_DASHBOARD_SECTION_VISIBILITY = {
    intelligentOctopus: true,
    foxessMode: true,
    deviceSettings: true,
    smartCharging: true,
    smartDischarging: false
};

window.linuxRuntime = false;
window.linuxRole = 'web';
window.linuxAuthRequired = false;
window.linuxAccessRequired = true;
window.linuxLocalConfiguration = false;
window.linuxLiveWsEnabled = false;
window.linuxRevision = null;
window.linuxDispatchSnapshot = null;

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function formatTelemetryNumber(value) {
    if (value === undefined || value === null || value === '') return '--';
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(2) : '--';
}

function readStoredJson(key, fallback = {}) {
    try {
        return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback));
    } catch (error) {
        console.warn(`Ignoring invalid saved ${key} data.`, error);
        return { ...fallback };
    }
}

function schedulePriceChartResize() {
    if (window.priceChartResizeFrame) cancelAnimationFrame(window.priceChartResizeFrame);
    window.priceChartResizeFrame = requestAnimationFrame(() => {
        importPriceChartInst?.resize();
        exportPriceChartInst?.resize();
        window.priceChartResizeFrame = null;
    });
}

function getDashboardSectionVisibility() {
    const saved = readStoredJson(DASHBOARD_SECTION_VISIBILITY_KEY, {});
    const visibility = { ...DEFAULT_DASHBOARD_SECTION_VISIBILITY, ...saved };
    if (!Object.prototype.hasOwnProperty.call(saved, 'smartDischarging')) {
        const automations = readStoredJson('foxAutomations', {});
        if (automations.exportCheck || automations.weeklyDischargeCheck) {
            visibility.smartDischarging = true;
        }
    }
    return visibility;
}

function applyDashboardSectionVisibility(visibility = getDashboardSectionVisibility()) {
    Object.entries(DASHBOARD_SECTION_IDS).forEach(([key, sectionId]) => {
        const visible = visibility[key] !== false;
        document.getElementById(sectionId)?.classList.toggle('dashboard-section-hidden', !visible);
        const control = document.getElementById(`show-section-${key}`);
        if (control) control.checked = visible;
    });
    window.dispatchEvent?.(new Event('dashboard-visibility-change'));
    schedulePriceChartResize();
}

function setDashboardSectionVisibility(sectionKey, visible) {
    if (!DASHBOARD_SECTION_IDS[sectionKey]) return;
    const visibility = getDashboardSectionVisibility();
    visibility[sectionKey] = Boolean(visible);
    localStorage.setItem(DASHBOARD_SECTION_VISIBILITY_KEY, JSON.stringify(visibility));
    applyDashboardSectionVisibility(visibility);
}

function markAutomationsDirty() {
    ['btn-save-unified', 'btn-save-discharge'].forEach(id => {
        const button = document.getElementById(id);
        if (!button) return;
        button.disabled = false;
        button.dataset.state = 'dirty';
        button.style.background = '#16a34a';
        button.style.cursor = 'pointer';
    });
}

function showToast(message) {
    const toast = document.getElementById('app-toast-notification');
    const messageElement = document.getElementById('toast-message');
    if (!toast || !messageElement) return;
    messageElement.textContent = message;
    toast.style.display = 'block';
    if (window.toastTimeout) clearTimeout(window.toastTimeout);
    window.toastTimeout = setTimeout(() => { toast.style.display = 'none'; }, 30000);
}

async function fetchJson(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
    let scheduleWrite = false;
    try { scheduleWrite = JSON.parse(options.body || '{}').url?.endsWith('/op/v3/device/scheduler/enable'); } catch { /* Other request bodies are not FoxESS commands. */ }
    const operation = () => window.requestPolicy
        ? window.requestPolicy.run(url, options, () => fetchJsonUnblocked(url, options, String(url).startsWith('/api/octopus') ? 20 * 60_000 : timeoutMs))
        : fetchJsonUnblocked(url, options, timeoutMs);
    return scheduleWrite && window.automationControl ? window.automationControl.write(operation) : operation();
}

function scheduleCommandSucceeded(url, options, result) {
    try { return result?.errno === 0 && JSON.parse(options.body || '{}').url?.endsWith('/scheduler/enable'); }
    catch { return false; }
}

async function fetchJsonUnblocked(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    let service = null;
    let channel = 'api';
    let requestLabel = '';
    try {
        const address = String(url);
        const payload = typeof options.body === 'string' ? JSON.parse(options.body) : {};
        const target = payload?.url || address;
        if (address.startsWith('/api/octopus') || target.includes('api.octopus.energy')) service = 'octopus';
        if (address.startsWith('/api/foxess') || target.includes('www.foxesscloud.com')) service = 'foxess';
        if (service) {
            requestLabel = service === 'octopus' ? (/obtainKrakenToken/.test(payload.query || payload.body?.query || '') ? 'Octopus sign-in' : 'Octopus data') : 'FoxESS via Google relay';
            channel = new URL(target, window.location.href).pathname;
            if (service === 'octopus') channel = channel.includes('/graphql') ? 'graphql' : channel.includes('/accounts/') ? 'account' : channel.includes('electricity-tariffs') ? 'tariff-request' : 'api';
        }
    } catch { /* Other request bodies are not integration requests. */ }
    const finish = service ? window.integrationMonitor?.start(service) : null;
    try {
        const linuxHeaders = window.linuxRuntime && String(url).startsWith('/api/')
            ? { 'X-Octopus-Access-Key': getLinuxAccessKey() }
            : {};
        const response = await fetch(url, {
            ...options,
            headers: { ...linuxHeaders, ...(options.headers || {}) },
            signal: controller.signal
        });
        if (response.status === 401 && window.linuxRemoteAccess) window.location.reload();
        // Read the body once. Stream cloning is unnecessary for rate-limit checks.
        let result = await response.json().catch(error => {
            if (!response.ok) return null;
            throw error;
        });
        let upstreamResponse = response;
        if (service === 'octopus' && !window.linuxRuntime && globalOctopusTransport === 'gas') {
            if (result?.relayVersion !== 2 || !Number.isInteger(result.status)) {
                throw new Error('Update your Google relay code, then deploy a new version. See Google relay setup help.');
            }
            const envelope = result;
            upstreamResponse = { status:envelope.status, ok:envelope.status >= 200 && envelope.status < 300,
                headers:{get:name=>name.toLowerCase()==='retry-after'?String(envelope.retryAfter || ''):null} };
            result = envelope.body;
        }
        if (service === 'octopus' && !window.linuxRuntime && window.requestPolicy) {
            const delay = window.retryDelay(upstreamResponse, result);
            if (delay) await window.requestPolicy.octopus.defer(delay);
        }
        if (service === 'foxess' && (isFoxRateLimitBody(result) || response.status === 429)) {
            noteFoxRateLimit(foxRetryAfterMs(response));
            const code = Number(result?.errno);
            const detail = result?.error || result?.msg
                || (code ? `FoxESS rate limit reached (code ${code}).` : 'FoxESS rate limit reached.');
            throw Object.assign(new Error(detail), {
                service: 'foxess',
                rateLimited: true,
                statusCode: response.status,
                retryAfterMs: Math.max(0, (Number(window.foxRateLimitedUntil) || 0) - Date.now())
            });
        }
        if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status} from ${new URL(url, window.location.href).hostname}`), {statusCode:response.status});
        if (!upstreamResponse.ok) throw Object.assign(new Error(`HTTP ${upstreamResponse.status} from Octopus`), {statusCode:upstreamResponse.status});
        if (service === 'octopus' && !result) throw new Error('Octopus returned an unreadable response. Try again later.');
        const fetchedAt = Number(response.headers?.get?.('X-Smart-Charging-Fetched-At'));
        if (result && typeof result === 'object' && (fetchedAt || channel === '/op/v3/device/scheduler/get')) {
            result._fetchedAt = fetchedAt || Date.now();
        }
        if (scheduleCommandSucceeded(url, options, result)) window.nextFoxTime = Date.now() + Math.max(600, foxRefreshInterval) * 1000;
        if (service) {
            const rejected = result?.errno !== undefined && result.errno !== 0;
            const graphError = Array.isArray(result?.errors) ? result.errors.length > 0 : Boolean(result?.errors);
            if (rejected || graphError) window.integrationMonitor?.failure(service, channel, rejected ? `API rejected the request (code ${result.errno}).` : 'The API rejected the data request.');
            else window.integrationMonitor?.success(service, channel);
        }
        return result;
    } catch (error) {
        if (service && !window.linuxRuntime && /^(Load failed|Failed to fetch|NetworkError.*)$/.test(error.message || '')) {
            error = Object.assign(new Error(`${requestLabel} could not connect. Your browser did not receive a readable response. Check network access, or retry later.`), {service,networkFailure:true});
        }
        if (service) error.service=service;
        if (service && error.statusCode !== 423) window.integrationMonitor?.failure(service, channel, error.name === 'AbortError' ? 'The service request timed out.' : error);
        if (error.name === 'AbortError') throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)} seconds`);
        throw error;
    } finally {
        clearTimeout(timeoutId);
        finish?.();
    }
}

async function fetchOctopusJson(url, options = {}, authMode = 'none') {
    if (!window.linuxRuntime && globalOctopusTransport !== 'gas') return fetchJson(url, options);
    let body = options.body || null;
    if (typeof body === 'string') {
        body = JSON.parse(body);
    }
    if (!window.linuxRuntime) {
        try {
            if (!globalGasUrl) throw new Error('Enter your Google relay URL to use Safari compatibility mode.');
            if (!octopusRelayChecks.has(globalGasUrl)) {
                const check = fetchJson(globalGasUrl, {method:'POST', body:JSON.stringify({action:'capabilities'})})
                    .then(result => {
                        if (result?.relayVersion !== 2 || result.octopus !== true) throw new Error('Update your Google relay code, then deploy a new version. See Google relay setup help.');
                    });
                octopusRelayChecks.set(globalGasUrl, check);
                const relayUrl = globalGasUrl;
                check.catch(() => octopusRelayChecks.delete(relayUrl));
            }
            await octopusRelayChecks.get(globalGasUrl);
            // No custom browser headers: this simple POST avoids Safari's Octopus preflight.
            return await fetchJson(globalGasUrl, {method:'POST', body:JSON.stringify({url,
                method:options.method || 'GET', headers:options.headers || {}, body})});
        } catch (error) {
            if (/^(Load failed|Failed to fetch|NetworkError.*)$/.test(error.message || '')) {
                error = new Error('Google relay could not connect. Check its deployment access and Web App URL.');
            }
            error.service = 'octopus';
            error.relaySetup = true;
            throw error;
        }
    }
    return fetchJson(LINUX_OCTOPUS_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            url,
            method: options.method || 'GET',
            body,
            authMode
        })
    });
}

function getLinuxAccessKey() {
    if (window.linuxRemoteAccess) return '';
    return localStorage.getItem(LINUX_ACCESS_STORAGE_KEY)
        || sessionStorage.getItem('linuxAccessKey')
        || document.getElementById('local-access-key')?.value.trim()
        || '';
}

function clearLinuxAccessKey() {
    localStorage.removeItem(LINUX_ACCESS_STORAGE_KEY);
    sessionStorage.removeItem('linuxAccessKey');
    const field = document.getElementById('local-access-key');
    if (field) field.value = '';
}

function toggleOctopusAccountVisibility() {
    const field = document.getElementById('acc');
    const button = document.getElementById('octopus-account-toggle');
    if (!field || !button) return;
    field.type = field.type === 'password' ? 'text' : 'password';
    button.textContent = field.type === 'password' ? 'Show' : 'Hide';
}

async function loadFoxLiveStatus() {
    if (!window.linuxRuntime || (window.linuxAuthRequired && !getLinuxAccessKey())) return;
    try {
        const status = await fetchJson('/api/foxess/live/status');
        renderFoxLiveStatus(status);
    } catch (error) {
        renderFoxLiveStatus({
            mode: 'live-ws',
            source: 'rest-fallback',
            state: 'fallback',
            lastError: error.message
        });
    }
}

async function detectLinuxRuntime() {
    try {
        const runtimeParameters = new URLSearchParams(window.location.search);
        const worker = runtimeParameters.get('worker') === '1';
        const client = runtimeParameters.get('client') === '1';
        const runtimeQuery = worker ? '?worker=1' : (client ? '?client=1' : '');
        const response = await fetch(`/api/runtime${runtimeQuery}`, { cache: 'no-store' });
        if (!response.ok) return;
        const runtime = await response.json();
        if (runtime.mode !== 'linux') return;

        window.desktopRuntime = runtime.hostPlatform === 'desktop';
        window.linuxRemoteAccess = runtime.remoteAccess === true;
        window.linuxRuntime = true;
        window.linuxRole = runtime.role;
        window.linuxAuthRequired = runtime.authRequired;
        window.linuxAccessRequired = runtime.accessRequired !== false;
        window.linuxLocalConfiguration = runtime.localConfiguration === true;
        piOneOffAvailable = runtime.oneOffCharge === true;
        if (piOneOffAvailable) startPiOneOffCharge(runtime.role);
        window.dispatchEvent(new Event('host-runtime-ready'));
        document.body.classList.add('linux-runtime', `linux-role-${runtime.role}`);
        if (window.linuxRemoteAccess) {
            document.querySelector('.linux-access-group label').textContent = '🔐 Remote Access Key';
            document.getElementById('local-access-key').placeholder = window.desktopRuntime ? 'Paste the key from desktop app → Remote Access' : 'Paste the remote key from Pi Configuration';
            document.querySelector('.linux-access-group small').textContent = 'Use your remote key. Your LAN access code is not needed.';
            document.querySelector('.linux-client-note strong').textContent = 'Secure remote dashboard';
            document.querySelector('.access-protected-copy').textContent = window.desktopRuntime ? 'Enter the Remote Access Key from desktop app → Remote Access.' : 'Enter the separate Remote Access Key shown on your Pi.';
            document.querySelector('.remove-access-button').textContent = '🔐 Sign Out';
        }
        if (runtime.authRequired) document.body.classList.add('linux-auth-required');
        if (!runtime.authRequired) {
            document.body.classList.add('linux-password-free');
        }
        if (!runtime.authRequired && runtime.role === 'dashboard') {
            await loadFoxLiveStatus();
        }
        document.querySelectorAll('[data-linux-version]').forEach(element => {
            element.textContent = `${window.desktopRuntime ? 'Desktop host' : 'Raspberry Pi'} v${runtime.version}`;
        });
        document.querySelectorAll('[data-linux-lan-url]').forEach(element => {
            const clientUrl = runtime.lanUrls?.[0] || window.location.origin;
            element.textContent = window.linuxRemoteAccess ? `Remote access: ${window.location.origin}` : `Mobile / LAN access: ${clientUrl}`;
        });
        const gasUrl = document.getElementById('gas-url');
        if (gasUrl) gasUrl.value = '/api/foxess';
        const buttonText = document.getElementById('btn-text');
        if (buttonText) buttonText.textContent = 'OPEN DASHBOARD';
    } catch {
        // Static GitHub Pages and downloaded HTML intentionally have no runtime endpoint.
    }
}

async function ensureLinuxAccess() {
    if (!window.linuxRuntime || !window.linuxAuthRequired) return true;
    const key = document.getElementById('local-access-key')?.value.trim()
        || sessionStorage.getItem('linuxAccessKey')
        || '';
    if (!key) {
        showError('Enter the access code configured in the Raspberry Pi server settings.');
        return false;
    }
    const response = await fetch('/api/auth', {
        method: 'POST',
        headers: { [window.linuxRemoteAccess ? 'X-Octopus-Remote-Key' : 'X-Octopus-Access-Key']: key }
    });
    if (!response.ok) {
        clearLinuxAccessKey();
        showError(response.status === 429 ? 'Too many attempts. Wait one minute.' : (window.linuxRemoteAccess ? 'The remote access key is incorrect.' : 'The LAN access code is incorrect.'));
        return false;
    }
    if (window.linuxRemoteAccess) {
        document.getElementById('local-access-key').value = '';
        window.linuxAuthRequired = false;
        return true; // The HttpOnly cookie holds the session; never persist the remote key in browser storage.
    }
    localStorage.setItem(LINUX_ACCESS_STORAGE_KEY, key);
    sessionStorage.setItem('linuxAccessKey', key);
    return true;
}

async function loadLinuxState() {
    if (!window.linuxRuntime) return {};
    const response = await fetch(LINUX_CONFIG_ENDPOINT, {
        headers: { 'X-Octopus-Access-Key': getLinuxAccessKey() },
        cache: 'no-store'
    });
    if (response.status === 401) throw new Error('LAN access code required');
    if (!response.ok) throw new Error(`Unable to load Raspberry Pi configuration (HTTP ${response.status})`);
    const state = await response.json();
    window.linuxRevision = state.revision || null;
    window.linuxServiceEnabled = state.serviceEnabled !== false;
    window.automationControl?.accept(state.automationPause || { paused: false, until: null, revision: 0 });
    if (state.automations) {
        localStorage.setItem('foxAutomations', JSON.stringify(state.automations));
    }
    window.refreshPreferences?.load(state.automations?.refreshIntervals);
    renderLiveWsMenuState(state);
    return state;
}

async function requestPiOneOffCharge(update, worker = false) {
    const headers = { 'X-Octopus-Access-Key': getLinuxAccessKey() };
    if (worker) headers['X-Octopus-Worker'] = '1';
    if (update) headers['Content-Type'] = 'application/json';
    const response = await fetch('/api/one-off-charge', {
        method: update ? 'POST' : 'GET', headers, cache: 'no-store',
        body: update ? JSON.stringify(update) : undefined,
        signal: AbortSignal.timeout(10000)
    });
    const state = await response.json();
    if (!response.ok) throw new Error(state.error || 'Could not read one-off charges.');
    return state;
}

function piOneOffPlan(state = piOneOffState, now = Date.now() / 1000) {
    const active = state?.slots.filter(slot => slot.start <= now && now < slot.end) || [];
    if (!active.length && !state?.cleanup) return null;
    return {
        active, revision: state.revision,
        key: JSON.stringify([state.revision, active, active.length ? window.oneOffCharge.civil(now).date : 'cleanup'])
    };
}

async function refreshPiOneOffWorker() {
    if (piOneOffWorkerPoll) return;
    piOneOffWorkerPoll = true;
    try {
        piOneOffState = await requestPiOneOffCharge(undefined, true);
        const plan = piOneOffPlan();
        const now = Date.now();
        if (plan && plan.key !== piOneOffConfirmedKey && canRunAutomaticActions()
            && (plan.key !== piOneOffAttemptKey || now - piOneOffAttemptAt >= 60000)) {
            await evaluateLocalAutomations(null, true, true);
        }
    } catch (error) {
        console.warn('Pi one-off schedule is unavailable.', error);
    } finally {
        piOneOffWorkerPoll = false;
    }
}

function startPiOneOffCharge(role) {
    if (role === 'worker') {
        void refreshPiOneOffWorker();
        setInterval(refreshPiOneOffWorker, 5000);
        return;
    }
    const panel = window.oneOffCharge?.mount(document.getElementById('one-off-charge-panel'), requestPiOneOffCharge, window.renderPiOneOffOverview);
    if (!panel) return;
    let reading = false;
    const refresh = async () => {
        if (reading || document.hidden || (window.linuxAuthRequired && !getLinuxAccessKey())) return;
        reading = true;
        try { panel.render(await requestPiOneOffCharge()); }
        catch { panel.unavailable(); }
        finally { reading = false; }
    };
    void refresh();
    setInterval(refresh, 5000);
}

async function updateLinuxState(update) {
    if (!window.linuxRuntime || window.linuxRole === 'worker') return;
    const response = await fetch(LINUX_CONFIG_ENDPOINT, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            'X-Octopus-Access-Key': getLinuxAccessKey()
        },
        body: JSON.stringify(update)
    });
    if (!response.ok) throw new Error(`Unable to save Raspberry Pi configuration (HTTP ${response.status})`);
    const result = await response.json();
    window.linuxRevision = result.revision;
}

async function updateLinuxLiveDemand(dispatches = []) {
    if (!window.linuxRuntime || window.linuxRole !== 'worker') return;
    const now = new Date();
    const active = dispatches
        .map(dispatch => ({
            start: new Date(dispatch.startDt),
            end: new Date(dispatch.endDt)
        }))
        .filter(window => window.start <= now && window.end > now)
        .sort((a, b) => a.start - b.start);
    const demand = {
        active: active.length > 0,
        startsAt: active[0]?.start.toISOString() || null,
        endsAt: active.length
            ? active.reduce((latest, window) => window.end > latest ? window.end : latest, active[0].end).toISOString()
            : null
    };
    const fingerprint = JSON.stringify(demand);
    if (fingerprint === window.lastLiveDemandFingerprint) return;
    window.lastLiveDemandFingerprint = fingerprint;
    try {
        await fetchJson('/api/live-demand', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Octopus-Worker': '1'
            },
            body: JSON.stringify(demand)
        });
    } catch (error) {
        window.lastLiveDemandFingerprint = null;
        console.warn('Unable to update on-demand Live WS state.', error);
    }
}

function normalizeLinuxDispatchSnapshot(snapshot = {}) {
    const statuses = new Set(['waiting', 'syncing', 'confirmed', 'partial', 'failed', 'disabled']);
    return {
        dispatches: Array.isArray(snapshot.dispatches) ? snapshot.dispatches : [],
        fingerprint: String(snapshot.fingerprint || ''),
        status: statuses.has(snapshot.status) ? snapshot.status : 'waiting',
        fetchedAt: snapshot.fetchedAt || null,
        updatedAt: snapshot.updatedAt || null,
        confirmedAt: snapshot.confirmedAt || null,
        scheduleFingerprint: snapshot.scheduleFingerprint || null,
        dayPlan: snapshot.dayPlan || null,
        error: snapshot.error || null,
        revision: Number(snapshot.revision || 0)
    };
}

async function publishLinuxDispatchSnapshot(dispatches, status, details = {}) {
    if (!window.linuxRuntime || window.linuxRole !== 'worker') return null;
    const response = await fetch(LINUX_DISPATCH_SNAPSHOT_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Octopus-Worker': '1'
        },
        body: JSON.stringify({
            dispatches: dispatches || [],
            status,
            fetchedAt: details.fetchedAt || new Date().toISOString(),
            scheduleFingerprint: details.scheduleFingerprint || null,
            dayPlan: details.dayPlan,
            error: details.error || null
        })
    });
    if (response.status === 409) {
        // A newer Octopus response became authoritative while this FoxESS
        // write was being confirmed. The queued evaluation will sync it next.
        return null;
    }
    if (!response.ok) throw new Error(`Unable to publish Smart Dispatch state (HTTP ${response.status})`);
    const snapshot = normalizeLinuxDispatchSnapshot(await response.json());
    window.linuxDispatchSnapshot = snapshot;
    return snapshot;
}

async function fetchLinuxDispatchSnapshot({ refreshFox = false } = {}) {
    if (!window.linuxRuntime || window.linuxRole === 'worker') return null;
    const response = await fetch(LINUX_DISPATCH_SNAPSHOT_ENDPOINT, {
        headers: { 'X-Octopus-Access-Key': getLinuxAccessKey() },
        cache: 'no-store'
    });
    if (response.status === 401) throw new Error('LAN access code required');
    if (!response.ok) throw new Error(`Unable to load Smart Dispatch state (HTTP ${response.status})`);
    const previous = window.linuxDispatchSnapshot;
    const snapshot = normalizeLinuxDispatchSnapshot(await response.json());
    const changed = !previous
        || previous.revision !== snapshot.revision
        || previous.status !== snapshot.status
        || previous.fingerprint !== snapshot.fingerprint;
    window.linuxDispatchSnapshot = snapshot;
    window.currentDispatches = snapshot.dispatches;
    renderRollingDayPlan(snapshot.dayPlan);
    renderDispatchScheduleList(snapshot.dispatches);
    renderProtectionOverview();
    if (refreshFox && changed && ['confirmed', 'partial'].includes(snapshot.status) && globalFoxSN && globalGasUrl) {
        await fetchFoxSchedules();
    }
    return snapshot;
}

function renderLiveWsMenuState(state = {}, status = null) {
    const selector = document.getElementById('live-ws-policy');
    const label = document.getElementById('live-ws-policy-state');
    if (typeof state.liveWsEnabled === 'boolean') {
        window.linuxLiveWsEnabled = state.liveWsEnabled;
    }
    const liveWsEnabled = window.linuxLiveWsEnabled;
    const selectedPolicy = status?.policy
        || state.liveWsPolicy
        || (state.liveWsOnDemand === false ? 'rest' : 'on-demand');
    const policy = liveWsEnabled ? selectedPolicy : 'rest';
    if (selector) {
        selector.querySelectorAll('option[value="on-demand"], option[value="always"]')
            .forEach(option => { option.disabled = !liveWsEnabled; });
        selector.value = policy;
        selector.dataset.savedPolicy = policy;
        selector.title = liveWsEnabled
            ? 'Choose how this client asks the Pi to obtain FoxESS telemetry.'
            : 'Enable Live WS in the Pi Configuration window to use a live mode.';
    }
    if (!label) return;
    if (!liveWsEnabled) {
        label.textContent = 'Live WS disabled in Configuration · official REST only';
    } else if (policy === 'rest') {
        label.textContent = 'Off · official REST only';
    } else if (status?.source === 'live-ws' && status?.state === 'live') {
        label.textContent = policy === 'always'
            ? 'Always · Live WS connected'
            : 'On-demand · active during dynamic charging';
    } else if (policy === 'always') {
        label.textContent = 'Always · connecting or using REST fallback';
    } else {
        label.textContent = 'On-demand · waiting for a dynamic charge';
    }
}

async function setLiveWsPolicy(policy) {
    const selector = document.getElementById('live-ws-policy');
    const previousPolicy = selector?.dataset.savedPolicy || 'on-demand';
    if (!['on-demand', 'always', 'rest'].includes(policy)) return;
    if (policy !== 'rest' && !window.linuxLiveWsEnabled) {
        if (selector) selector.value = 'rest';
        showToast('Enable Live WS and enter the FoxESS web-login credentials in Pi Configuration first.');
        return;
    }
    if (selector) selector.disabled = true;
    try {
        await updateLinuxState({ liveWsPolicy: policy });
        const state = await loadLinuxState();
        const status = await fetchJson('/api/foxess/live/status');
        renderLiveWsMenuState(state, status);
        renderFoxLiveStatus(status);
        renderProtectionOverview();
        showToast(policy !== 'rest' && status.mode === 'rest'
            ? 'Live WS is disabled in Pi Configuration. Enable it there before selecting a live mode.'
            : (policy === 'always'
                ? 'Always Live WS selected. Official REST remains available as automatic fallback.'
                : (policy === 'on-demand'
                    ? 'Live WS will connect only while a dynamic Octopus charge is active.'
                    : 'Official REST only selected. Live WS is disabled.')));
    } catch (error) {
        if (selector) selector.value = previousPolicy;
        showToast(`Unable to change Live WS mode: ${error.message}`);
    } finally {
        if (selector) selector.disabled = false;
    }
}

async function removeSavedAccessCode() {
    if (window.linuxRemoteAccess) {
        const response = await fetch('/api/logout', { method: 'POST' });
        if (!response.ok && response.status !== 401) return showToast('Could not sign out. Try again.');
        window.location.reload();
        return;
    }
    clearLinuxAccessKey();
    activeCredentials = null;
    sessionStorage.removeItem('sessionCredentials');
    if (refreshTimerId !== null) clearInterval(refreshTimerId);
    refreshTimerId = null;
    foxScheduleReadbackTimeoutIds.forEach(clearTimeout);
    foxScheduleReadbackTimeoutIds = [];
    if (linuxLiveTelemetryPollId !== null) clearInterval(linuxLiveTelemetryPollId);
    linuxLiveTelemetryPollId = null;
    if (linuxDispatchSnapshotPollId !== null) clearInterval(linuxDispatchSnapshotPollId);
    linuxDispatchSnapshotPollId = null;
    document.getElementById('dashboard')?.classList.remove('visible');
    const login = document.getElementById('login-layout');
    if (login) login.style.display = 'flex';
    closeAllDrawers();
    const error = document.getElementById('error');
    if (error) {
        error.textContent = 'Access code removed from this device. Enter it again to reconnect.';
        error.style.display = 'block';
    }
    document.getElementById('local-access-key')?.focus();
}

function scheduleFoxScheduleReadbacks() {
    if (!window.linuxRuntime || window.linuxRole === 'worker' || !globalFoxSN || !globalGasUrl) return;

    // The dashboard only presents the worker's authoritative dispatch state.
    // Once that state is confirmed, refresh FoxESS promptly so both columns
    // show the exact schedule that passed the worker's REST readback.
    foxScheduleReadbackTimeoutIds.forEach(clearTimeout);
    foxScheduleReadbackTimeoutIds = [1000, 5000, 15000].map(delay => setTimeout(() => {
        fetchFoxSchedules().catch(error => {
            console.warn('FoxESS schedule readback after worker confirmation failed.', error);
        });
    }, delay));
}

function getDispatchScheduleFingerprint(dispatches) {
    return JSON.stringify((dispatches || [])
        .map(dispatch => ({ startDt: dispatch.startDt, endDt: dispatch.endDt }))
        .sort((a, b) => String(a.startDt).localeCompare(String(b.startDt)) || String(a.endDt).localeCompare(String(b.endDt))));
}

function updateDispatchScheduleFingerprint(dispatches) {
    const fingerprint = getDispatchScheduleFingerprint(dispatches);
    const changed = fingerprint !== lastDispatchesStr;
    lastDispatchesStr = fingerprint;
    return changed;
}

function getEffectiveOctopusRefreshInterval() {
    if (window.linuxRuntime && window.linuxRole === 'worker') {
        return Math.max(octoRefreshInterval, LINUX_WORKER_OCTOPUS_INTERVAL_SECONDS);
    }
    return Math.max(60, octoRefreshInterval);
}

let linuxDashboardResumeRefreshPromise = null;

function refreshLinuxDashboardAfterResume() {
    if (!window.linuxRuntime || window.linuxRole === 'worker' || !activeCredentials) return Promise.resolve();
    if (document.visibilityState === 'hidden') return Promise.resolve();
    if (linuxDashboardResumeRefreshPromise) return linuxDashboardResumeRefreshPromise;

    linuxDashboardResumeRefreshPromise = (async () => {
        await initDashboard(true);
        await fetchLinuxDispatchSnapshot({ refreshFox: true });
        if (globalFoxSN && globalGasUrl) await fetchFoxSchedules();
    })().catch(error => {
        console.warn('Raspberry Pi dashboard refresh after resume failed.', error);
    }).finally(() => {
        linuxDashboardResumeRefreshPromise = null;
    });

    return linuxDashboardResumeRefreshPromise;
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshLinuxDashboardAfterResume();
});
window.addEventListener('pageshow', refreshLinuxDashboardAfterResume);
window.addEventListener('focus', refreshLinuxDashboardAfterResume);

function startLinuxWorkerConfigPoll() {
    if (!window.linuxRuntime || window.linuxRole !== 'worker' || linuxConfigPollId !== null) return;
    linuxConfigPollId = setInterval(async () => {
        try {
            const previousRevision = window.linuxRevision;
            const previousEnabled = window.linuxServiceEnabled;
            const state = await loadLinuxState();
            if (state.credentials && (state.revision !== previousRevision || previousEnabled !== window.linuxServiceEnabled)) {
                window.location.reload();
            }
        } catch (error) {
            console.warn('Raspberry Pi configuration poll failed.', error);
        }
    }, 15000);
}

function canRunAutomaticActions() {
    return window.linuxServiceEnabled !== false && !window.automationControl?.isPaused() && (!window.linuxRuntime || window.linuxRole === 'worker');
}

function populateCredentialInputs(credentials) {
    document.getElementById('acc').value = credentials?.acc || '';
    document.getElementById('api').value = credentials?.api || '';
    document.getElementById('fox-sn').value = credentials?.foxSN || '';
    document.getElementById('fox-token').value = credentials?.foxToken || '';
    const liveMode = document.getElementById('fox-live-mode');
    const webUsername = document.getElementById('fox-web-username');
    const webPassword = document.getElementById('fox-web-password');
    if (liveMode) liveMode.value = credentials?.foxLiveMode === 'rest' ? 'rest' : 'live-ws';
    if (webUsername) webUsername.value = credentials?.foxWebUsername || '';
    if (webPassword) webPassword.value = credentials?.foxWebPassword || '';
    document.getElementById('gas-url').value = window.linuxRuntime
        ? '/api/foxess'
        : (credentials?.gasUrl || '');
    const transport = document.getElementById('octopus-transport');
    if (transport) transport.value = credentials?.octopusTransport === 'gas' ? 'gas' : 'direct';
    updateFoxLiveSettingsVisibility();
}

function getCredentialInputs() {
    return {
        acc: document.getElementById('acc')?.value.trim() || '',
        api: document.getElementById('api')?.value.trim() || '',
        foxSN: document.getElementById('fox-sn')?.value.trim() || '',
        foxToken: document.getElementById('fox-token')?.value.trim() || '',
        octopusTransport: document.getElementById('octopus-transport')?.value === 'gas' ? 'gas' : 'direct',
        foxLiveMode: document.getElementById('fox-live-mode')?.value === 'rest' ? 'rest' : 'live-ws',
        foxWebUsername: document.getElementById('fox-web-username')?.value.trim() || '',
        foxWebPassword: document.getElementById('fox-web-password')?.value.trim() || '',
        gasUrl: window.linuxRuntime
            ? '/api/foxess'
            : (document.getElementById('gas-url')?.value.trim() || '')
    };
}

function updateFoxLiveSettingsVisibility() {
    const mode = document.getElementById('fox-live-mode')?.value || 'live-ws';
    const credentials = document.getElementById('fox-live-credentials');
    if (credentials) credentials.style.display = mode === 'rest' ? 'none' : 'block';
}

function describeFoxLiveStatus(status) {
    if (status?.source === 'live-ws' && status?.state === 'live') {
        return status?.policy === 'always' ? 'LIVE WS · ALWAYS' : 'LIVE WS · DYNAMIC CHARGE';
    }
    if (status?.reason === 'waiting-for-dynamic-schedule') return 'ON-DEMAND STANDBY · REST';
    if (status?.mode === 'rest') return 'OFFICIAL REST';
    if (status?.reason === 'live-credentials-empty') return 'REST FALLBACK — LIVE LOGIN EMPTY';
    if (status?.state === 'connecting') return 'CONNECTING';
    return 'REST FALLBACK';
}

function isFoxLiveStatusHealthy(status) {
    return status?.source === 'live-ws'
        && (status?.connected === true || status?.state === 'live');
}

function renderFoxLiveStatus(status, messageTarget = null) {
    const label = describeFoxLiveStatus(status);
    const sourceBadge = document.getElementById('fox-live-source-badge');
    const setupBadge = document.getElementById('fox-live-setup-status');
    const scheduleFetchButton = document.getElementById('fox-schedules-fetch-button');
    const hideManualFetch = isFoxLiveStatusHealthy(status);
    const badgeClass = status?.source === 'live-ws'
        ? 'badge off-peak'
        : (status?.state === 'connecting' || status?.state === 'standby' || status?.mode === 'rest'
            ? 'badge neutral'
            : 'badge peak');
    if (sourceBadge) {
        sourceBadge.textContent = label;
        sourceBadge.className = badgeClass;
    }
    if (setupBadge) {
        setupBadge.textContent = label;
        setupBadge.className = badgeClass;
    }
    if (scheduleFetchButton) scheduleFetchButton.style.display = hideManualFetch ? 'none' : '';
    renderLiveWsMenuState({ liveWsPolicy: status?.policy }, status);
    if (messageTarget) {
        const reason = status?.lastError
            ? ` ${status.lastError}`
            : (status?.reason === 'live-credentials-empty'
                ? ' Enter both optional FoxESS web-login fields to enable Live WS.'
                : '');
        messageTarget.textContent = `${label}.${reason}`;
    }
}

function getActiveAgreement(meterPoint, now = new Date()) {
    const nowTime = now.getTime();
    return (meterPoint?.agreements || [])
        .filter(agreement => {
            const validFrom = agreement.valid_from ? new Date(agreement.valid_from).getTime() : -Infinity;
            const validTo = agreement.valid_to ? new Date(agreement.valid_to).getTime() : Infinity;
            return validFrom <= nowTime && nowTime < validTo;
        })
        .sort((a, b) => new Date(b.valid_from || 0) - new Date(a.valid_from || 0))[0] || null;
}

function selectActiveElectricityTariffs(accountData, now = new Date()) {
    const meterPoints = (accountData?.properties || [])
        .flatMap(property => property?.electricity_meter_points || []);

    const selectByDirection = isExport => meterPoints
        .filter(meterPoint => isExport ? meterPoint?.is_export === true : meterPoint?.is_export !== true)
        .map(meterPoint => ({ meterPoint, agreement: getActiveAgreement(meterPoint, now) }))
        .filter(selection => selection.agreement)
        .sort((a, b) => new Date(b.agreement.valid_from || 0) - new Date(a.agreement.valid_from || 0))[0] || null;

    return {
        importTariff: selectByDirection(false),
        exportTariff: selectByDirection(true)
    };
}

function getProductCodeFromTariffCode(tariffCode) {
    return String(tariffCode || '').split('-').slice(2, -1).join('-');
}

function assertValidOctopusGraphqlResponse(response, options) {
    options = options || {};
    const requireDispatches = options.requireDispatches === true;
    const errors = Array.isArray(response?.errors) ? response.errors : [];
    if (errors.length > 0) {
        const message = errors
            .map(error => error?.extensions?.errorDescription || error?.message)
            .filter(Boolean)
            .join('; ');
        throw new Error('Octopus API error: ' + (message || 'The response was rejected'));
    }
    if (!response?.data) throw new Error('Octopus API returned no data');
    if (requireDispatches) {
        const windows = response.data.plannedDispatches;
        if (!Array.isArray(windows)) throw new Error('Octopus API did not return a Smart Dispatch schedule');
        if (windows.some(slot => {
            const start = Date.parse(slot?.startDt), end = Date.parse(slot?.endDt);
            return !Number.isFinite(start) || !Number.isFinite(end) || end <= start;
        })) throw new Error('Octopus API returned an invalid Smart Dispatch window');
    }
    return response.data;
}

function getLinkedDeviceLabel(device) {
    if (!device) return 'NOT REPORTED';
    const label = device.provider
        || device.chargePointMake
        || device.vehicleMake
        || (device.status ? 'CONNECTED DEVICE' : 'DEVICE DETAILS AVAILABLE');
    return String(label).trim().toUpperCase();
}

function getRateAtTime(rates, time) {
    const timeValue = time instanceof Date ? time.getTime() : new Date(time).getTime();
    return (rates || []).find(rate => {
        const validFrom = rate.valid_from ? new Date(rate.valid_from).getTime() : -Infinity;
        const validTo = rate.valid_to ? new Date(rate.valid_to).getTime() : Infinity;
        return validFrom <= timeValue && timeValue < validTo;
    }) || null;
}

function getTariffSlotsForDate(rates, date = new Date()) {
    const slots = [];
    for (let minute = 0; minute < 24 * 60; minute += 30) {
        const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minute, 0);
        const end = new Date(start.getTime() + 30 * 60 * 1000);
        const rate = getRateAtTime(rates, start);
        if (!rate) continue;
        slots.push({
            ...rate,
            valid_from: start.toISOString(),
            valid_to: end.toISOString()
        });
    }
    return slots;
}

async function fetchTariffRates(tariffCode) {
    if (!tariffCode) return [];
    const productCode = getProductCodeFromTariffCode(tariffCode);
    if (!productCode) throw new Error(`Unable to identify product from tariff ${tariffCode}`);
    const tariffUrl = `https://api.octopus.energy/v1/products/${encodeURIComponent(productCode)}/electricity-tariffs/${encodeURIComponent(tariffCode)}`;
    const ratesData = await fetchOctopusJson(
        `${tariffUrl}/standard-unit-rates/`
    );
    const standardRates = Array.isArray(ratesData?.results) ? ratesData.results : [];
    if (standardRates.length > 0 || !/(^|-)IOG(?:-|$)/i.test(productCode)) return standardRates;

    // Fixed Intelligent Octopus Go products publish grid prices through the
    // four-rate day/night endpoints, so standard-unit-rates is intentionally
    // empty. Convert the fixed 23:30–05:30 grid window into the same half-hour
    // timeline used by Agile and legacy Intelligent Octopus tariffs.
    const [dayData, nightData] = await Promise.all([
        fetchOctopusJson(`${tariffUrl}/day-unit-rates/`),
        fetchOctopusJson(`${tariffUrl}/night-unit-rates/`)
    ]);
    return buildIntelligentGoFixedRates(dayData?.results, nightData?.results);
}

function buildIntelligentGoFixedRates(dayRates = [], nightRates = [], now = new Date()) {
    if (!dayRates.length || !nightRates.length) return [];
    const slots = [];
    for (const dayOffset of [-1, 0, 1]) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
        for (let minute = 0; minute < 24 * 60; minute += 30) {
            const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minute, 0);
            const end = new Date(start.getTime() + 30 * 60 * 1000);
            const isNight = minute >= 23 * 60 + 30 || minute < 5 * 60 + 30;
            const source = getRateAtTime(isNight ? nightRates : dayRates, start);
            if (!source) continue;
            slots.push({
                ...source,
                valid_from: start.toISOString(),
                valid_to: end.toISOString()
            });
        }
    }
    return slots;
}

function openCredentialDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(CREDENTIAL_DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('keys');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function getCredentialKey() {
    const database = await openCredentialDatabase();
    const existingKey = await new Promise((resolve, reject) => {
        const request = database.transaction('keys').objectStore('keys').get('credential-key');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    if (existingKey) {
        database.close();
        return existingKey;
    }

    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await new Promise((resolve, reject) => {
        const request = database.transaction('keys', 'readwrite').objectStore('keys').put(key, 'credential-key');
        request.onsuccess = resolve;
        request.onerror = () => reject(request.error);
    });
    database.close();
    return key;
}

async function saveCredentials(credentials) {
    activeCredentials = { ...credentials };
    if (window.linuxRuntime) {
        const linuxCredentials = { ...credentials, gasUrl: '/api/foxess' };
        activeCredentials = linuxCredentials;
        sessionStorage.setItem('sessionCredentials', JSON.stringify(linuxCredentials));
        return;
    }
    try {
        const key = await getCredentialKey();
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const plaintext = new TextEncoder().encode(JSON.stringify(credentials));
        const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));
        const encode = bytes => btoa(String.fromCharCode(...bytes));
        localStorage.setItem(CREDENTIAL_STORAGE_KEY, JSON.stringify({ iv: encode(iv), data: encode(ciphertext) }));
        sessionStorage.removeItem('sessionCredentials');
    } catch (error) {
        console.warn('Encrypted persistent storage unavailable; using session-only storage.', error);
        sessionStorage.setItem('sessionCredentials', JSON.stringify(credentials));
    }
    ['octoAcc', 'octoApi', 'foxSn', 'foxToken', 'gasUrl'].forEach(key => localStorage.removeItem(key));
}

async function loadCredentials() {
    if (window.linuxRuntime) {
        const state = await loadLinuxState();
        if (state.credentials) {
            activeCredentials = { ...state.credentials, gasUrl: '/api/foxess' };
            sessionStorage.setItem('sessionCredentials', JSON.stringify(activeCredentials));
            return activeCredentials;
        }
        return null;
    }
    const sessionCredentials = sessionStorage.getItem('sessionCredentials');
    if (sessionCredentials) return JSON.parse(sessionCredentials);
    const stored = localStorage.getItem(CREDENTIAL_STORAGE_KEY);
    if (!stored) return null;
    try {
        const payload = JSON.parse(stored);
        const decode = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));
        const key = await getCredentialKey();
        const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(payload.iv) }, key, decode(payload.data));
        return JSON.parse(new TextDecoder().decode(plaintext));
    } catch (error) {
        console.warn('Unable to decrypt saved credentials.', error);
        localStorage.removeItem(CREDENTIAL_STORAGE_KEY);
        return null;
    }
}

let autoConnectTimer = null;
let autoConnectCountdown = 10;

function startAutoConnect() {
    const btn = document.getElementById('btn');
    const btnText = document.getElementById('btn-text');
    const timerUI = document.getElementById('auto-connect-timer');
    const timerSec = document.getElementById('auto-connect-sec');
    
    btnText.textContent = "Cancel Auto-Connect";
    btn.style.backgroundColor = ""; 
    timerUI.style.display = "block";
    
    autoConnectCountdown = 10;
    timerSec.textContent = autoConnectCountdown;
    timerUI.style.setProperty('--progress', '100%');
    
    autoConnectTimer = setInterval(() => {
        autoConnectCountdown--;
        timerSec.textContent = autoConnectCountdown;
        timerUI.style.setProperty('--progress', `${(autoConnectCountdown / 10) * 100}%`);
        
        if (autoConnectCountdown <= 0) {
            clearInterval(autoConnectTimer);
            autoConnectTimer = null;
            btnText.textContent = "CONNECT";
            btn.style.backgroundColor = ""; 
            timerUI.style.display = "none";
            initDashboard();
        }
    }, 1000);
}

async function handleConnectClick() {
    if (autoConnectTimer) {
        clearInterval(autoConnectTimer);
        autoConnectTimer = null;
        const btn = document.getElementById('btn');
        const btnText = document.getElementById('btn-text');
        const timerUI = document.getElementById('auto-connect-timer');
        
        btnText.textContent = "CONNECT";
        btn.style.backgroundColor = ""; 
        timerUI.style.display = "none";
    }
    {
        try {
            if (!(await ensureLinuxAccess())) return;
            if (window.linuxRuntime) {
                const state = await loadLinuxState();
                activeCredentials = state.credentials
                    ? { ...state.credentials, gasUrl: '/api/foxess' }
                    : null;
                if (!activeCredentials?.acc || !activeCredentials?.api) {
                    throw new Error('Complete the integration setup from the Pi taskbar Configuration first.');
                }
            }
            await initDashboard();
        } catch (error) {
            showError(error.message);
        }
    }
}

function toggleDrawer(idToOpen) {
    const target = document.getElementById(idToOpen);
    const backdrop = document.getElementById('drawer-backdrop');
    const alternativeId = idToOpen === 'why-use-panel' ? 'setup-guide-panel' : 'why-use-panel';
    const alternative = document.getElementById(alternativeId);

    alternative.classList.remove('open');
    
    if (target.classList.contains('open')) {
        target.classList.remove('open');
        backdrop.classList.remove('visible');
    } else {
        target.classList.add('open');
        // Only trigger the backdrop filter if the screen width is narrow
        if (window.innerWidth <= 1650) {
            backdrop.classList.add('visible');
        } else {
            backdrop.classList.remove('visible');
        }
    }
}

function toggleAppMenu() {
    const panel = document.getElementById('app-menu-panel');
    const backdrop = document.getElementById('drawer-backdrop');
    if (panel.classList.contains('open')) {
        panel.classList.remove('open');
        backdrop.classList.remove('visible');
    } else {
        closeAllDrawers(); // Close others first
        panel.classList.add('open');
        backdrop.classList.add('visible');
    }
}

function closeAllDrawers() {
    document.getElementById('why-use-panel')?.classList.remove('open');
    document.getElementById('setup-guide-panel')?.classList.remove('open');
    document.getElementById('app-menu-panel')?.classList.remove('open');
    document.getElementById('drawer-backdrop')?.classList.remove('visible');
}

function forceOctoRefresh() { if (octoCountdown > 2) window.nextOctoTime = Date.now() + 1000; }
function forceFoxRefresh() { if (foxCountdown > 2) window.nextFoxTime = Date.now() + 1000; }
let localWorkModeState = "Unknown";

function applyOctoInterval() { return window.refreshPreferences?.apply('octopus'); }
function applyFoxInterval() { return window.refreshPreferences?.apply('foxess'); }

function updateCircleTimer(id, current, max) {
    const percentage = Math.max(0, (current / max) * 100);
    
    // Aggressively disable the transition on reset to prevent backward animation
        if (percentage >= 100) {
            document.body.classList.add('no-timer-transition');
            void document.body.offsetHeight; // Force browser reflow to apply instant snap instantly
        } else {
            document.body.classList.remove('no-timer-transition');
        }
    
    // Update API badges
    const badgeId = id.replace('-timer', '-api-badge');
    const badgeEl = document.getElementById(badgeId);
    if (badgeEl) badgeEl.style.setProperty('--progress', `${percentage}%`);
    
    // Sync global CSS variables for the automation block borders
    if (id === 'octo-timer') {
        document.documentElement.style.setProperty('--octo-progress', `${percentage}%`);
    } else if (id === 'fox-timer') {
        document.documentElement.style.setProperty('--fox-progress', `${percentage}%`);
    }
}
let isCurrentlyUpdatingMode = false;

// API limit tracker
function incrementFoxApi() {
    const today = new Date().toISOString().split('T')[0];
    let apiData = JSON.parse(localStorage.getItem('foxApiTracker') || '{"date": "", "count": 0}');
    if (apiData.date !== today) { apiData = { date: today, count: 1 }; } 
    else { apiData.count += 1; }
    localStorage.setItem('foxApiTracker', JSON.stringify(apiData));
    // On the Pi the server counts real outbound calls and updates this display.
    if (window.linuxRuntime) return;
    const counterSpan = document.getElementById('fox-api-counter');
    if(counterSpan) counterSpan.textContent = apiData.count;
}

function openLicenseModal(isFirstLoad) {
    const btnContainer = document.getElementById('license-modal-buttons');
    if (isFirstLoad) {
        btnContainer.innerHTML = `<button onclick="acceptLicense()" style="background: #10b981; width: auto; padding: 0.75rem 2rem; font-size: 1rem;">Continue</button>`;
    } else {
        btnContainer.innerHTML = `<button onclick="document.getElementById('license-modal').style.display='none'" class="btn-clear" style="width: auto; padding: 0.6rem 2rem;">Close Window</button>`;
    }
    document.getElementById('license-modal').style.display = 'flex';
}

function acceptLicense() {
    localStorage.setItem('licenseAccepted', 'true');
    document.getElementById('license-modal').style.display = 'none';
}

function updateThemeButtons(theme) {
    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
        btn.innerHTML = theme === 'dark' ? '☀️ Light Mode' : '🌗 Dark Mode';
    });
}

function toggleDarkMode() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const newTheme = isDark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
    updateThemeButtons(newTheme);
    
    // Force Chart to immediately redraw to reflect new theme colors
    window.lastChartState = null;
    if (window.dailyMaxPrice !== undefined && window.dailyMinPrice !== undefined) {
        drawPriceCharts(window.dailyMaxPrice, window.dailyMinPrice, window.currentDispatches || []);
    }
}

// On Load init
document.addEventListener("DOMContentLoaded", async () => {
    applyDashboardSectionVisibility();
    await detectLinuxRuntime();
    const savedTheme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeButtons(savedTheme);
    if (!localStorage.getItem('licenseAccepted')) {
        openLicenseModal(true);
    }
    const today = new Date().toISOString().split('T')[0];
    let apiData = JSON.parse(localStorage.getItem('foxApiTracker') || '{"date": "", "count": 0}');
    if (apiData.date !== today) apiData.count = 0;
    const counterSpan = document.getElementById('fox-api-counter');
    if(counterSpan) counterSpan.textContent = apiData.count;

    const legacyCredentials = !window.linuxRuntime && localStorage.getItem('octoApi') ? {
        acc: localStorage.getItem('octoAcc') || '',
        api: localStorage.getItem('octoApi') || '',
        foxSN: localStorage.getItem('foxSn') || '',
        foxToken: localStorage.getItem('foxToken') || '',
        gasUrl: localStorage.getItem('gasUrl') || ''
    } : null;
    if (legacyCredentials) await saveCredentials(legacyCredentials);

    let credentials = legacyCredentials;
    const savedLinuxAccessKey = window.linuxRuntime ? getLinuxAccessKey() : '';
    if (savedLinuxAccessKey) {
        const field = document.getElementById('local-access-key');
        if (field) field.value = savedLinuxAccessKey;
    }
    if (window.linuxRuntime && window.linuxAuthRequired && savedLinuxAccessKey) {
        const accessValid = await ensureLinuxAccess();
        if (!accessValid) credentials = null;
    }
    if (!credentials && (!window.linuxRuntime || !window.linuxAuthRequired || getLinuxAccessKey())) {
        try {
            credentials = await loadCredentials();
        } catch (error) {
            console.warn('Saved Raspberry Pi configuration is locked.', error);
        }
    }
    const hasCreds = Boolean(credentials?.acc && credentials?.api);
    if (credentials) {
        activeCredentials = { ...credentials };
        if (!window.linuxRuntime) {
            populateCredentialInputs(credentials);
        }
    }

    if (hasCreds && window.linuxRuntime) {
        try {
            await initDashboard();
        } catch (error) {
            console.warn('Automatic Raspberry Pi dashboard connection failed.', error);
        }
    } else if (hasCreds) {
        window.savedWebSetupAvailable = true;
        window.dispatchEvent(new Event('web-setup-restored'));
        startAutoConnect();
    }
    startLinuxWorkerConfigPoll();

    // Master Clock Ticker - Drives real-time evaluation
    setInterval(() => {
        const now = new Date();
        
        // Kiosk Auto-Refresh: Hard reload the page daily at 03:00:00 to clear browser memory leaks
        if (now.getHours() === 3 && now.getMinutes() === 0 && now.getSeconds() === 0) {
            window.location.reload(true);
        }
        const clockEl = document.getElementById('real-time-clock');
        if (clockEl) {
            clockEl.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        }
        if (now.getSeconds() === 0) renderProtectionOverview(now);
        
        // If we are exactly 30 seconds past a scheduled boundary, force refresh device status
        if (window.activeFoxGroups && window.activeFoxGroups.length > 0 && now.getSeconds() === 30) {
            const h = now.getHours(), m = now.getMinutes();
            const isBoundary = window.activeFoxGroups.some(g => 
                (g.startHour === h && g.startMinute === m) || (g.endHour === h && g.endMinute === m)
            );
            if (isBoundary && typeof fetchCurrentWorkMode === 'function') {
                fetchCurrentWorkMode(true); // Bypass cache on schedule boundary
            }
        }
    }, 1000);
});

window.addEventListener('resize', schedulePriceChartResize, { passive: true });

async function clearCredentials() {
    if (window.linuxRuntime) {
        const response = await fetch(LINUX_CONFIG_ENDPOINT, {
            method: 'DELETE',
            headers: { 'X-Octopus-Access-Key': getLinuxAccessKey() }
        });
        if (!response.ok) {
            showToast(`Raspberry Pi configuration could not be wiped (HTTP ${response.status}).`);
            return;
        }
    }
    localStorage.clear();
    sessionStorage.clear();
    await new Promise(resolve => {
        const request = indexedDB.deleteDatabase(CREDENTIAL_DB_NAME);
        request.onsuccess = resolve;
        request.onerror = resolve;
        request.onblocked = resolve;
    });
    document.querySelectorAll('input').forEach(input => input.value = '');
    document.getElementById('wipe-modal').style.display = 'none';
    location.reload(); 
}

let pendingImportContent = "";

function showExportModal() {
    document.getElementById('export-pass-1').value = '';
    document.getElementById('export-pass-2').value = '';
    document.getElementById('export-error').style.display = 'none';
    document.getElementById('export-modal').style.display = 'flex';
}

function executeExport() {
    const pass1 = document.getElementById('export-pass-1').value;
    const pass2 = document.getElementById('export-pass-2').value;
    const errDiv = document.getElementById('export-error');
    
    if (!pass1) { errDiv.textContent = 'Password cannot be empty!'; errDiv.style.display = 'block'; return; }
    if (pass1 !== pass2) { errDiv.textContent = 'Passwords do not match!'; errDiv.style.display = 'block'; return; }

    const config = {
        acc: document.getElementById('acc').value,
        api: document.getElementById('api').value,
        foxSN: document.getElementById('fox-sn').value,
        foxToken: document.getElementById('fox-token').value,
        gasUrl: document.getElementById('gas-url').value,
        octopusTransport: document.getElementById('octopus-transport')?.value === 'gas' ? 'gas' : 'direct'
    };

    // Encrypt object
    const encrypted = CryptoJS.AES.encrypt(JSON.stringify(config), pass1).toString();
    
    // Generate filename
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const filename = `App_Config_${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.enc`;

    // Trigger download
    const blob = new Blob([encrypted], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    document.getElementById('export-modal').style.display = 'none';
}

function handleImportFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        pendingImportContent = e.target.result;
        document.getElementById('import-pass').value = '';
        document.getElementById('import-error').style.display = 'none';
        document.getElementById('import-modal').style.display = 'flex';
    };
    reader.readAsText(file);
}

async function executeImport() {
    const pass = document.getElementById('import-pass').value;
    const errDiv = document.getElementById('import-error');
    
    try {
        const decrypted = CryptoJS.AES.decrypt(pendingImportContent, pass).toString(CryptoJS.enc.Utf8);
        if (!decrypted) throw new Error("Wrong password");
        
        const config = JSON.parse(decrypted);
        
        // Populate Inputs
        populateCredentialInputs(config);
        
        await saveCredentials(config);

        document.getElementById('import-modal').style.display = 'none';
        document.getElementById('import-file').value = ''; // reset file input
        initDashboard();
    } catch (e) {
        errDiv.style.display = 'block';
    }
}

let octopusTariffState = null;
let octopusTariffPromise = null;
let octopusTariffNextAt = 0;
let octopusTariffRetryTimer = null;
let octopusTariffProblem = false;
let octopusTariffProgress = 0;
let octopusTariffHostPending = false;
let octopusTariffCached = false;
let tariffPublicationPromise = Promise.resolve();
const tariffClientDiagnostics = {attemptAt:null,receivedAt:null,renderedAt:null,readError:false,readStatus:null,renderError:false,transport:null};
function renderTariffsSafely(dispatches) {
    try {
        renderOctopusTariffs(dispatches);
        tariffClientDiagnostics.renderedAt=Date.now();tariffClientDiagnostics.renderError=false;
        window.integrationMonitor?.success('octopus','tariff-render');
    } catch(error) {
        tariffClientDiagnostics.renderError=true;
        window.integrationMonitor?.failure('octopus','tariff-render',new Error('Price display could not be rendered.'));
    }
}
function publishTariffSnapshot(pending) {
    if (!window.linuxRuntime || window.linuxRole !== 'worker') return Promise.resolve();
    const body = JSON.stringify({state:octopusTariffState,pending,problem:octopusTariffProblem,progress:octopusTariffProgress});
    tariffPublicationPromise = tariffPublicationPromise.catch(() => {}).then(() => fetchJson('/api/tariff-snapshot', {
        method:'POST',headers:{'Content-Type':'application/json','X-Octopus-Worker':'1'},body
    })).catch(() => { console.warn('Tariff snapshot publication failed; the next update will retry.'); });
    return tariffPublicationPromise;
}
async function readTariffSnapshot() {
    tariffClientDiagnostics.attemptAt=Date.now();
    try {
        const snapshot = await fetchJson('/api/tariff-snapshot', {cache:'no-store'});
        if (snapshot.state && (!Array.isArray(snapshot.state.importRates) || !Array.isArray(snapshot.state.exportRates))) throw new Error('Invalid tariff snapshot');
        if (snapshot.state) octopusTariffState = snapshot.state;
        else if (!snapshot.problem) octopusTariffState = null;
        octopusTariffProgress = snapshot.progress || 0;
        octopusTariffHostPending = snapshot.pending === true;
        octopusTariffCached = snapshot.cached === true;
        octopusTariffProblem = snapshot.problem === true;
        tariffClientDiagnostics.receivedAt=Date.now();tariffClientDiagnostics.readError=false;tariffClientDiagnostics.readStatus=200;
        const meta=snapshot.transport || {};
        tariffClientDiagnostics.transport={revision:Number.isSafeInteger(meta.revision)?meta.revision:null,
            publishedAt:Number.isFinite(meta.publishedAt)?meta.publishedAt:null,servedAt:Number.isFinite(meta.servedAt)?meta.servedAt:null};
        window.integrationMonitor?.success('octopus','tariff-snapshot');
    } catch(error) {
        octopusTariffProblem = true;tariffClientDiagnostics.readError=true;
        tariffClientDiagnostics.readStatus=Number.isInteger(error.statusCode)?error.statusCode:null;
        const safeProblem=tariffClientDiagnostics.readStatus?`Host price snapshot failed (HTTP ${tariffClientDiagnostics.readStatus}).`:/timed? ?out|timeout/i.test(error.message || '')?'Host price snapshot request timed out.':'Host price snapshot could not be read.';
        window.integrationMonitor?.failure('octopus','tariff-snapshot',new Error(safeProblem));
    }
}
function refreshOctopusTariffs(acc, api) {
    if (window.linuxRuntime && window.linuxServiceEnabled === false) return null;
    if (octopusTariffPromise || (Date.now() < octopusTariffNextAt && !(window.linuxRuntime && window.linuxRole !== 'worker'))) return octopusTariffPromise;
    if (octopusTariffRetryTimer !== null) clearTimeout(octopusTariffRetryTimer);
    octopusTariffRetryTimer = null;
    octopusTariffProblem = false;
    octopusTariffProgress = 0;
    octopusTariffPromise = (async () => {
        if (window.linuxRuntime && window.linuxRole !== 'worker') { await readTariffSnapshot(); return; }
        const accData = await fetchOctopusJson(`https://api.octopus.energy/v1/accounts/${encodeURIComponent(acc)}/`, {
            headers: { 'Authorization': 'Basic ' + btoa(api + ':') }
        }, 'basic');
        const { importTariff, exportTariff } = selectActiveElectricityTariffs(accData);
        const importTariffCode = importTariff?.agreement?.tariff_code || 'Data unavailable';
        const exportTariffCode = exportTariff?.agreement?.tariff_code || 'Not available';
        const previous = octopusTariffState;
        octopusTariffState = { importTariffCode, exportTariffCode,
            importRates: previous?.importTariffCode === importTariffCode ? previous.importRates : [],
            exportRates: previous?.exportTariffCode === exportTariffCode ? previous.exportRates : [] };
        renderTariffsSafely();
        void publishTariffSnapshot(true);
        await Promise.allSettled(['import', 'export'].map(async prefix => {
            try {
                const code = prefix === 'import' ? importTariff?.agreement?.tariff_code : exportTariff?.agreement?.tariff_code;
                octopusTariffState[prefix + 'Rates'] = await fetchTariffRates(code);
                window.integrationMonitor?.success('octopus', prefix + '-tariff');
            } catch (error) {
                octopusTariffProblem = true;
                window.integrationMonitor?.failure('octopus', prefix + '-tariff', error);
            } finally {
                octopusTariffProgress++;
                const prices = octopusTariffState.importRates.map(rate => rate.value_inc_vat).filter(Number.isFinite);
                octopusTariffState.minRate = prices.length ? Math.min(...prices) : null;
                octopusTariffState.maxRate = prices.length ? Math.max(...prices) : null;
                // A queued import must not hide an export price that is ready.
                renderTariffsSafely();
                void publishTariffSnapshot(true);
            }
        }));
        octopusTariffState.updatedAt = Date.now();
        window.integrationMonitor?.success('octopus', 'tariff-data');
    })().catch(error => {
        octopusTariffProblem = true;
        window.integrationMonitor?.failure('octopus', 'tariff-data', error);
        console.warn('Tariff update failed; available prices remain unchanged.');
    }).finally(() => {
        octopusTariffPromise = null;
        octopusTariffNextAt = Date.now() + (octopusTariffProblem ? 60_000 : 30 * 60_000);
        // Update presentation directly, even while initial dashboard startup is pending.
        // A redraw must not authenticate, fetch dispatches, or write a schedule.
        void publishTariffSnapshot(false);
        if (octopusTariffProblem || (window.linuxRuntime && window.linuxRole !== 'worker')) octopusTariffRetryTimer = setTimeout(() => {
            octopusTariffRetryTimer = null;
            void refreshOctopusTariffs(acc, api);
        }, window.linuxRuntime && window.linuxRole !== 'worker' ? 5000 : 60_000);
        renderTariffsSafely();
    });
    if (!(window.linuxRuntime && window.linuxRole !== 'worker')) renderTariffsSafely();
    return octopusTariffPromise;
}

function renderOctopusTariffs(dispatches = window.currentDispatches || []) {
    const { importTariffCode = 'Data unavailable', exportTariffCode = 'Not available', minRate = null, maxRate = null,
        importRates = window.importRates || [], exportRates = window.exportRates || [] } = octopusTariffState || {};

    // Import is always the primary/default tariff. Keep todayRates as a
    // compatibility alias for existing chart and target-price behaviour.
    // Restart recovery is presentation only. Never expose cached rates to rules.
    window.importRates = octopusTariffCached ? [] : importRates;
    window.exportRates = octopusTariffCached ? [] : exportRates;
    window.todayRates = window.importRates;
    window.dailyMinPrice = octopusTariffCached ? null : minRate;
    window.dailyMaxPrice = octopusTariffCached ? null : maxRate;

    // --- FIXED PRICING LOGIC ---
    // Look up the exact live price based on current time
    const nowTime = new Date().getTime();
    let livePrice = null;
    let isOffPeak = false;
    let activeDispatch = false;

    if (importRates.length > 0) {
        const currentBlock = getRateAtTime(importRates, nowTime);
        if (currentBlock) {
            livePrice = parseFloat(currentBlock.value_inc_vat.toFixed(2));
            // Determine 'off-peak' status using robust timestamp comparisons
            activeDispatch = dispatches.some(d => {
                const start = new Date(d.startDt).getTime();
                const end = new Date(d.endDt).getTime();
                return nowTime >= start && nowTime < end;
            });

            // Override with lowest daily off-peak price if inside a smart dispatch window
            if (activeDispatch) {
                livePrice = minRate;
            }

            isOffPeak = (livePrice <= minRate + 0.1) || activeDispatch;
        }
    }
    window.currentLivePrice = octopusTariffCached ? null : livePrice;
    const currentExportBlock = getRateAtTime(exportRates, nowTime);
    const liveExportPrice = currentExportBlock
        ? parseFloat(currentExportBlock.value_inc_vat.toFixed(2))
        : null;

    window.tariffPresentation = {importPrice:livePrice,exportPrice:liveExportPrice,cached:octopusTariffCached};

    // The unattended worker has no presentation role. Never create charts or
    // mutate its legacy layout while publishing authoritative tariff data.
    if (window.linuxRuntime && window.linuxRole === 'worker') return { importTariffCode, exportTariffCode, minRate, maxRate };

    let priceLabel = "🔴 STANDARD RATE";
    let badgeClass = "peak";
    if (activeDispatch) {
        priceLabel = "⚡ SMART DISPATCH";
        badgeClass = "live";
    } else if (isOffPeak) {
        priceLabel = "🟢 OFF-PEAK ACTIVE";
        badgeClass = "off-peak";
    }
    const displayPrice = window.priceDisplay ? escapeHtml(window.priceDisplay.format(livePrice)) : livePrice !== null ? livePrice + 'p' : '--p';
    const priceUnit = window.priceDisplay ? escapeHtml(window.priceDisplay.unit()) : 'p/kWh';

    document.getElementById('ui-pricing').innerHTML = `
        <div class="tariff-live-grid">
            <div class="tariff-live-card tariff-live-import">
                <div class="tariff-live-heading">
                    <span>⬇ Import tariff</span>
                    <span class="badge ${badgeClass}">${priceLabel}</span>
                </div>
                <div class="tariff-live-price">${displayPrice}</div>
                <div class="tariff-live-unit">Live grid purchase rate · ${priceUnit}</div>
                <div class="tariff-live-note">Lowest daily import: <strong>${Number.isFinite(minRate) ? window.priceDisplay ? escapeHtml(window.priceDisplay.format(minRate)) : minRate + 'p' : 'Pending'}</strong></div>
            </div>
            <div class="tariff-live-card tariff-live-export">
                <div class="tariff-live-heading">
                    <span>⬆ Export tariff</span>
                    <span class="tariff-direction-badge">SEG</span>
                </div>
                <div class="tariff-live-price">${window.priceDisplay ? escapeHtml(window.priceDisplay.format(liveExportPrice)) : liveExportPrice !== null ? liveExportPrice + 'p' : '--p'}</div>
                <div class="tariff-live-unit">Live grid payment rate · ${priceUnit}</div>
                <div class="tariff-live-note">${liveExportPrice !== null ? 'Paid for electricity sent to the grid' : 'Waiting for active export rate data'}</div>
            </div>
        </div>
    `;

    const status = document.getElementById('tariff-data-status');
    if (status) {
        status.dataset.state = octopusTariffProblem ? 'error' : (octopusTariffPromise || octopusTariffHostPending) ? 'loading' : 'ready';
        status.textContent = octopusTariffCached
            ? `Last-known prices (${new Date(octopusTariffState.updatedAt).toLocaleString()}). Waiting for worker confirmation${octopusTariffProblem ? '; the latest update failed' : ''}.`
            : octopusTariffProblem
            ? 'Price update failed. Available rates remain shown. Automatic retry continues.'
            : (octopusTariffPromise || octopusTariffHostPending)
                ? (window.linuxRuntime && !window.desktopRuntime
                    ? `Loading electricity prices (${octopusTariffProgress}/2 ready)… Pi requests are queued at least 60 seconds apart. This can take several minutes.`
                    : 'Loading electricity prices…')
                : octopusTariffState?.updatedAt
                    ? `Prices checked: ${new Date(octopusTariffState.updatedAt).toLocaleTimeString()}`
                    : 'Waiting for electricity prices…';
    }
    for (const [id, code] of [['dashboard-import-tariff', importTariffCode], ['dashboard-export-tariff', exportTariffCode]]) {
        const element = document.getElementById(id);
        if (element) element.textContent = code;
    }
    drawPriceCharts(maxRate, minRate, dispatches, importRates, exportRates);
    return { importTariffCode, exportTariffCode, minRate, maxRate };
}

let dashboardRefreshPromise = null;
function initDashboard(isAutoRefresh = false, retryCount = 1) {
    if (dashboardRefreshPromise) return dashboardRefreshPromise;
    dashboardRefreshPromise = refreshDashboard(isAutoRefresh, retryCount).finally(() => { dashboardRefreshPromise = null; });
    return dashboardRefreshPromise;
}

async function refreshDashboard(isAutoRefresh = false, retryCount = 1) {
    if (window.linuxRuntime && window.linuxServiceEnabled === false) return;
    const credentials = window.linuxRuntime
        ? activeCredentials
        : getCredentialInputs();
    const acc = credentials?.acc || '';
    const api = credentials?.api || '';
    globalFoxSN = credentials?.foxSN || '';
    globalFoxToken = credentials?.foxToken || '';
    globalGasUrl = window.linuxRuntime ? '/api/foxess' : (credentials?.gasUrl || '');
    globalOctopusTransport = credentials?.octopusTransport === 'gas' ? 'gas' : 'direct';
    
    const btn = document.getElementById('btn');
    const errorDiv = document.getElementById('error');
    let connectionProgressTimer = null;
    let connectionStep = 'Signing in to Octopus';

    if (!isAutoRefresh) {
        errorDiv.style.display = 'none';
        if (!acc || !api) { showError('Please provide Octopus API credentials.'); return; }
        btn.textContent = 'Fetching Data...';
        btn.disabled = true;
        
        // Show Dimmed Loading Overlay
        const loader = document.getElementById('loading-overlay');
        loader.style.display = 'flex';
        const updateProgress = () => {
            const budget = window.requestPolicy?.octopus;
            const waiting = budget?.activity === 'waiting' && budget.nextAt > Date.now();
            const title = document.getElementById('loading-title');
            const message = document.getElementById('loading-message');
            if (title) title.textContent = waiting ? 'Waiting for Octopus' : connectionStep;
            if (message) message.textContent = waiting
                ? `The API requested a cooldown. Retrying in ${Math.ceil((budget.nextAt - Date.now()) / 1000)} seconds.`
                : 'Connecting your saved accounts. Please keep this page open.';
        };
        updateProgress();
        connectionProgressTimer = setInterval(updateProgress, 250);
        
        // A queued Octopus request can intentionally wait longer than five seconds.
        // Keep the connection action pending until it completes.
        if (!window.requestPolicy) setTimeout(() => {
            if (loader.style.display === 'flex') {
                loader.style.display = 'none';
                btn.textContent = 'Refresh Now';
                btn.disabled = false;
            }
        }, 5000);
    }

    try {
        if (!isAutoRefresh && canRunAutomaticActions()) loadAutomations(0, 0);
        const GRAPHQL_URL = 'https://api.octopus.energy/v1/graphql/';

        // Authentication and data requests share one outbound budget.
        const workerOnlyQuery = window.linuxRuntime && window.linuxRole === 'worker';
        const shouldFetchDispatches = !window.linuxRuntime || workerOnlyQuery;
        const dashboardQuery = {
            query: `query getGoData($acc: String!) {
                ${workerOnlyQuery ? '' : 'registeredKrakenflexDevice(accountNumber: $acc) { provider vehicleMake vehicleModel chargePointMake chargePointModel status }'}
                ${workerOnlyQuery ? '' : 'vehicleChargingPreferences(accountNumber: $acc) { weekdayTargetTime weekdayTargetSoc }'}
                ${shouldFetchDispatches ? 'plannedDispatches(accountNumber: $acc) { startDt endDt }' : ''}
            }`,
            variables: { acc }
        };

        // 1–2. Authenticate and fetch Octopus dashboard data. On Raspberry Pi,
        // the service performs authentication so API credentials never enter a
        // remote mobile or LAN browser.
        const resumeRevision = automationResumeRevision;
        let gqlData;
        if (window.linuxRuntime && !workerOnlyQuery) {
            connectionStep = 'Reading server data';
            gqlData = await fetchJson('/api/dashboard-snapshot', { cache:'no-store' });
        } else if (window.linuxRuntime) {
            connectionStep = 'Reading charging windows';
            gqlData = await fetchOctopusJson(GRAPHQL_URL, {
                method: 'POST',
                body: JSON.stringify(dashboardQuery)
            }, 'graphql');
        } else {
            const authData = await fetchOctopusJson(GRAPHQL_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: `mutation { obtainKrakenToken(input: { APIKey: ${JSON.stringify(api)} }) { token } }` })
            });
            if (authData.errors || !authData.data?.obtainKrakenToken?.token) {
                throw new Error(authData.errors?.[0]?.message || 'Octopus authentication failed.');
            }
            connectionStep = 'Reading charging windows';
            gqlData = await fetchOctopusJson(GRAPHQL_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': authData.data.obtainKrakenToken.token },
                body: JSON.stringify(dashboardQuery)
            });
        }
        const gqlResult = assertValidOctopusGraphqlResponse(gqlData, { requireDispatches: shouldFetchDispatches });
        // This channel tracks browser transport recovery. Host API failures remain
        // authoritative in the separate server integration state.
        window.integrationMonitor?.success('octopus', 'dashboard-data');
        const device = gqlResult.registeredKrakenflexDevice;
        const prefs = gqlResult.vehicleChargingPreferences;
        let dispatches = gqlResult.plannedDispatches || [];
        if (window.linuxRuntime && window.linuxRole !== 'worker') {
            const snapshot = await fetchLinuxDispatchSnapshot();
            dispatches = snapshot?.dispatches || [];
        }
        window.currentDispatches = dispatches;
        if (!window.linuxRuntime || workerOnlyQuery) {
            if (resumeRevision === automationResumeRevision) {
                if (Array.isArray(gqlResult.plannedDispatches)) automationDispatchAt = Date.now();
                if (workerOnlyQuery && piOneOffAvailable) piOneOffDispatchAt = Date.now();
            }
        }
        await updateLinuxLiveDemand(dispatches);
        renderProtectionOverview();

        // Once Octopus reports a changed Smart Dispatch schedule, write the
        // conflict-resolved FoxESS schedule immediately. Do not wait for tariff
        // requests to finish or for the next worker interval. The worker first
        // publishes this exact revision as syncing; dashboards consume that
        // authoritative snapshot and never a separate Octopus response.
        const dispatchesChanged = updateDispatchScheduleFingerprint(dispatches);
        if (dispatchesChanged || (automationResumePending && automationDispatchAt)) {
            if (window.linuxRuntime && window.linuxRole === 'worker') {
                const dispatchEnabled = document.getElementById('toggle-auto-dispatch')?.checked === true
                    || readStoredJson('foxAutomations', {}).dispatchCheck === true;
                await publishLinuxDispatchSnapshot(dispatches, dispatchEnabled ? 'syncing' : 'disabled');
            }
            if ((isAutoRefresh || document.getElementById('toggle-auto-dispatch')?.checked) && hasEnabledLocalAutomation() && canRunAutomaticActions()) {
                await evaluateLocalAutomations(null, true);
            }
        }

        // Only the worker performs hosted Octopus reads. Tariff work starts
        // after dispatch reconciliation and publishes a shared display snapshot.
        if (workerOnlyQuery) {
            if (piOneOffAvailable && piOneOffPlan()?.key !== piOneOffConfirmedKey) await refreshPiOneOffWorker();
            void refreshOctopusTariffs(acc, api);
            if (!isAutoRefresh) {
                loadAutomations(0, 0);
                startAutoRefreshTimer();
                if (globalFoxSN && globalGasUrl) {
                    startLinuxLiveTelemetryPoll();
                    await fetchFoxSchedules();
                    await fetchCurrentWorkMode();
                    if (hasEnabledLocalAutomation()) {
                        await evaluateLocalAutomations(null, true);
                        await fetchFoxSchedules();
                    }
                }
            }
            return;
        }

        // Save valid credentials
        if (!isAutoRefresh) {
            await saveCredentials({
                ...credentials,
                acc,
                api,
                foxSN: globalFoxSN,
                foxToken: globalFoxToken,
                gasUrl: globalGasUrl
            });
        }

        void refreshOctopusTariffs(acc, api);
        const { importTariffCode, exportTariffCode, minRate, maxRate } = renderOctopusTariffs(dispatches);

        // --- UI RENDERING ---
        if (!isAutoRefresh) {
            document.getElementById('loading-overlay').style.display = 'none';
        }
        document.getElementById('login-layout').style.display = 'none';
        document.getElementById('dashboard').classList.add('visible');

        const octoBadge = document.getElementById('octo-api-badge');
        const octoText = document.getElementById('octo-api-text');
        if (octoText) octoText.textContent = gqlData._serverSnapshot?.pending ? 'WAITING FOR SERVER DATA' : '🟢 API CONNECTED';
        if (octoBadge) octoBadge.className = gqlData._serverSnapshot?.pending ? 'badge neutral' : 'badge off-peak countdown-border';

        window.dashboardAccountNumber = acc;
        document.getElementById('ui-account-details').innerHTML = `
            <li class="account-number-row">
                <span class="label">Account Number</span>
                <span class="account-secret-control">
                    <span class="val" id="dashboard-account-number">••••••••</span>
                    <button type="button" class="inline-visibility-button" id="dashboard-account-toggle" onclick="toggleDashboardAccountVisibility()">Show</button>
                </span>
            </li>
            <li><span class="label">Linked Device</span> <span class="val" style="color: var(--accent);">${escapeHtml(getLinkedDeviceLabel(device))}</span></li>
            <li><span class="label">Import Tariff Code</span> <span id="dashboard-import-tariff" class="val" style="font-size: 0.8rem; font-family: monospace;">${escapeHtml(importTariffCode)}</span></li>
            <li><span class="label">Export Tariff Code</span> <span id="dashboard-export-tariff" class="val" style="font-size: 0.8rem; font-family: monospace;">${escapeHtml(exportTariffCode)}</span></li>
        `;

        if (device) {
            const deviceStatus = String(device.status || 'UNKNOWN').toUpperCase();
            document.getElementById('ui-device-status').textContent = deviceStatus;
            document.getElementById('ui-device-status').className = `badge ${deviceStatus === 'LIVE' ? 'live' : 'neutral'}`;
            document.getElementById('ui-device-prefs').innerHTML = `
                <li><span class="label">EV Info</span> <span class="val">${escapeHtml(device.vehicleMake || '')} ${escapeHtml(device.vehicleModel || 'Unknown')}</span></li>
                <li><span class="label">Charge Point</span> <span class="val">${escapeHtml(device.chargePointMake || '')} ${escapeHtml(device.chargePointModel || 'Unknown')}</span></li>
                <li><span class="label">Target Time</span> <span class="val">${escapeHtml(prefs?.weekdayTargetTime || 'N/A')}</span></li>
                <li><span class="label">Charge Limit</span> <span class="val">${escapeHtml(prefs?.weekdayTargetSoc ? prefs.weekdayTargetSoc + '%' : 'N/A')}</span></li>
            `;
        }

        previewDischargeTimes();
        
        renderDispatchScheduleList(dispatches);
        renderProtectionOverview();

        if (!isAutoRefresh) {
            loadAutomations(minRate, maxRate);
            startAutoRefreshTimer();
            if (globalFoxSN && globalGasUrl) {
                // Start Pi live telemetry independently of the first REST
                // schedule/mode request. If REST is temporarily unavailable,
                // an already healthy Live WS stream can still update the UI.
                startLinuxLiveTelemetryPoll();
                startLinuxDispatchSnapshotPoll();
                await fetchFoxSchedules(); 
                await fetchCurrentWorkMode(); 
                
                // Smart Startup Sync: Pass true to enable strict remote configuration verification
                if (hasEnabledLocalAutomation()) {
                    await evaluateLocalAutomations(null, true); 
                    await fetchFoxSchedules(); 
                }
            }
        }

    } catch (err) {
        window.integrationMonitor?.failure('octopus', 'dashboard-data', err);
        if (window.linuxRuntime && window.linuxRole === 'worker' && refreshTimerId === null) {
            // A transient Octopus error during boot must not strand the worker.
            // Load the saved rules and keep the conservative retry loop alive
            // while preserving the last server-side dispatch snapshot.
            loadAutomations(0, 0);
            startAutoRefreshTimer();
        }
        if (isAutoRefresh && (err.networkFailure || err.message === 'Load failed' || err.message === 'Failed to fetch') && retryCount > 0) {
            console.warn("Network error caught, retrying automatically...");
            setTimeout(() => initDashboard(isAutoRefresh, retryCount - 1), 60_000);
            return;
        }
        if (!isAutoRefresh) {
            document.getElementById('loading-overlay').style.display = 'none';
            showError(err.message, err.service || 'octopus');
        }
    } finally {
        if (connectionProgressTimer !== null) clearInterval(connectionProgressTimer);
        if (!isAutoRefresh) {
            document.getElementById('loading-overlay').style.display = 'none';
            btn.textContent = 'Connect'; btn.disabled = false;
        }
    }
}

function startAutoRefreshTimer() {
    window.refreshPreferences?.load(readStoredJson('foxAutomations',{}).refreshIntervals);
    const initialOctoInterval = getEffectiveOctopusRefreshInterval();
    window.nextOctoTime = Date.now() + (initialOctoInterval * 1000);
    window.nextFoxTime = Date.now() + (foxRefreshInterval * 1000);

    if (refreshTimerId !== null) clearInterval(refreshTimerId);
    refreshTimerId = setInterval(() => {
        const now = Date.now();
        const effectiveOctoInterval = getEffectiveOctopusRefreshInterval();
        if (now >= nextRollingScheduleAt && canRunAutomaticActions()) {
            nextRollingScheduleAt = now + 60_000;
            void evaluateLocalAutomations(null, true);
        }
        
        // 1. Octopus Logic Loop
        octoCountdown = Math.max(0, Math.ceil((window.nextOctoTime - now) / 1000));
        updateCircleTimer('octo-timer', octoCountdown, effectiveOctoInterval);
        
        if (now >= window.nextOctoTime) {
            window.nextOctoTime = now + (effectiveOctoInterval * 1000);
            initDashboard(true).then(() => {
                // Tariff slots, Smart Dispatches, and today's weekly windows can
                // all change after an Octopus refresh. Rebuild the complete,
                // conflict-resolved timeline once instead of updating one rule.
                if (hasEnabledLocalAutomation()) {
                    evaluateLocalAutomations(null, true);
                }
                updateCircleTimer('octo-timer', octoCountdown, effectiveOctoInterval);
            });
        }

        // 2. FoxESS Logic Loop
        if (globalFoxSN) {
            foxCountdown = Math.max(0, Math.ceil((window.nextFoxTime - now) / 1000));
            updateCircleTimer('fox-timer', foxCountdown, foxRefreshInterval);
            
            if (now >= window.nextFoxTime) {
                window.nextFoxTime = now + (Math.max(600, foxRefreshInterval) * 1000);
                fetchFoxSchedules().then(() => {
                    if (hasEnabledLocalAutomation()) {
                        evaluateLocalAutomations(null, true);
                    }
                });
            }
        }
    }, 1000);
}

// ==========================================
// AUTOMATIONS CONTROLLER
// ==========================================

function getFoxHeaders(apiPath) {
    const timestamp = Date.now().toString();
    const signString = `${apiPath}\\r\\n${globalFoxToken}\\r\\n${timestamp}`;
    return {
        'Content-Type': 'application/json',
        'token': globalFoxToken,
        'timestamp': timestamp,
        'signature': CryptoJS.MD5(signString).toString(),
        'lang': 'en'
    };
}

function applyFoxTelemetry(values = {}, source = 'rest', updatedAt = null) {
    window.lastFoxTelemetry = { ...(window.lastFoxTelemetry || {}), ...values };
    const telemetry = window.lastFoxTelemetry;
    const powerFields = ['gridConsumptionPower','feedinPower','batChargePower','batDischargePower'];
    if (powerFields.some(key => values[key] === null || values[key] === undefined || values[key] === '' || !Number.isFinite(Number(values[key])))) {
        window.integrationMonitor?.failure('foxess', 'power-readings', 'Grid or battery power is unavailable in the latest FoxESS reading. Last valid values may still be shown.');
    } else window.integrationMonitor?.success('foxess', 'power-readings');
    const findVal = name => telemetry[name] ?? '--';
    const batterySoc = findVal('SoC');
    if (updatedAt) window.lastFoxTelemetryUpdate = updatedAt;
    if (batterySoc !== '--') {
        localWorkModeState = getEffectiveFoxWorkMode(window.baseFoxWorkMode || localWorkModeState);
        updateModeBadge(localWorkModeState, batterySoc);
    }
    renderProtectionOverview();

    const autoResumeEnabled = document.getElementById('toggle-auto-resume')?.checked &&
        !(window.foxCutoffBackupSupported && readStoredJson('foxAutomations', {}).chargeCutoffMode !== 'Standby');
    if (autoResumeEnabled && canRunAutomaticActions() && batterySoc !== '--' && !piOneOffPlan()?.active.length) {
        if (window.activeFoxGroups && window.activeFoxGroups.length > 0) {
            const resumeNow = new Date();
            const nowMins = resumeNow.getHours() * 60 + resumeNow.getMinutes();
            const dispatchActiveNow = (window.currentDispatches || []).some(dispatch => {
                const start = new Date(dispatch.startDt);
                const end = new Date(dispatch.endDt);
                return start <= resumeNow && end > resumeNow;
            });
            const activeSch = window.activeFoxGroups.find(group => {
                let endMins = group.endHour * 60 + group.endMinute;
                if (endMins === 0 || (group.endHour === 23 && group.endMinute === 59)) endMins = 1440;
                const sources = getAutomationSourcesForGroup(group, resumeNow);
                const autoResumeSource = getAutoResumeSource(sources, dispatchActiveNow);
                group.__autoResumeSource = autoResumeSource;
                return !dispatchActiveNow
                    && (group.startHour * 60 + group.startMinute) <= nowMins
                    && endMins > nowMins
                    && group.workMode === 'ForceCharge'
                    && autoResumeSource;
            });

            if (activeSch && !isCurrentlyUpdatingMode && !window.autoResumeInProgress) {
                const activeSocLimit = activeSch.extraParam?.fdSoc
                    || activeSch.fdSoc
                    || parseInt(document.getElementById('target-soc-limit')?.value || 80);
                if (parseInt(batterySoc) >= activeSocLimit) {
                    console.log(`Target SOC (${activeSocLimit}%) reached via ${source}. Auto-resuming Self-Use...`);
                    const automationSource = activeSch.__autoResumeSource;
                    const until = getAutoResumeUntil(automationSource, activeSch, resumeNow);
                    window.fulfilledSchedule = { source: automationSource, until: until.getTime() };
                    window.autoResumeInProgress = true;
                    Promise.resolve(evaluateLocalAutomations(null, true))
                        .catch(error => showToast(`Auto-resume schedule update failed: ${error.message}`))
                        .finally(() => { window.autoResumeInProgress = false; });
                }
            }
        }
    }
    return batterySoc;
}

async function fetchLinuxLiveTelemetry(force = false) {
    if (!window.linuxRuntime || !globalFoxSN || linuxLiveTelemetryBusy) return;
    linuxLiveTelemetryBusy = true;
    window.nextLinuxTelemetryAt = Date.now() + 5000;
    try {
        const telemetry = await fetchJson(`${LINUX_FOX_LIVE_ENDPOINT}${force === true ? '?refresh=1' : ''}`, {}, 25000);
        renderFoxLiveStatus(telemetry);
        applyFoxTelemetry(telemetry.values || {}, telemetry.source, telemetry.updatedAt);
        if (!telemetry.cached && telemetry.source !== 'live-ws') incrementFoxApi();
        const foxText = document.getElementById('fox-api-text');
        const foxBadge = document.getElementById('fox-api-badge');
        const callBudget = telemetry.rateLimit || null;
        if (foxText) foxText.textContent = callBudget?.cooldownUntil
            ? `🔴 RATE LIMIT · ${Math.max(1, Math.round((Number(callBudget.retryAfterMs) || 0) / 60_000))} MIN`
            : (telemetry.source === 'live-ws'
                ? '🟢 LIVE WS'
                : (telemetry.source === 'rest' ? '🟢 OFFICIAL REST' : '🟠 REST FALLBACK'));
        if (foxBadge) foxBadge.className = !callBudget?.cooldownUntil && telemetry.source === 'live-ws'
            ? 'badge off-peak countdown-border'
            : 'badge peak countdown-border';
        // The Pi server counts real outbound calls, so its counter owns this display.
        const foxCounter = document.getElementById('fox-api-counter');
        if (window.linuxRuntime && foxCounter && Number.isSafeInteger(callBudget?.callsToday)) {
            foxCounter.textContent = callBudget.callsToday;
        }
    } catch (error) {
        renderFoxLiveStatus({
            mode: 'live-ws',
            source: 'rest-fallback',
            state: 'fallback',
            lastError: error.message
        });
    } finally {
        linuxLiveTelemetryBusy = false;
    }
}

function startLinuxLiveTelemetryPoll() {
    if (!window.linuxRuntime || linuxLiveTelemetryPollId !== null) return;
    void fetchLinuxLiveTelemetry();
    linuxLiveTelemetryPollId = setInterval(() => { void fetchLinuxLiveTelemetry(); }, 5000);
}

async function pollLinuxDispatchSnapshot() {
    if (!window.linuxRuntime || window.linuxRole === 'worker' || linuxDispatchSnapshotBusy) return;
    linuxDispatchSnapshotBusy = true;
    try {
        const previousStatus = window.linuxDispatchSnapshot?.status;
        const previousFingerprint = window.linuxDispatchSnapshot?.fingerprint;
        const snapshot = await fetchLinuxDispatchSnapshot({ refreshFox: true });
        if (
            snapshot?.status === 'confirmed'
            && (previousStatus !== 'confirmed' || previousFingerprint !== snapshot.fingerprint)
        ) scheduleFoxScheduleReadbacks();
    } catch (error) {
        console.warn('Unable to refresh the worker Smart Dispatch state.', error);
    } finally {
        linuxDispatchSnapshotBusy = false;
    }
}

function startLinuxDispatchSnapshotPoll() {
    if (!window.linuxRuntime || window.linuxRole === 'worker' || linuxDispatchSnapshotPollId !== null) return;
    void pollLinuxDispatchSnapshot();
    linuxDispatchSnapshotPollId = setInterval(pollLinuxDispatchSnapshot, 5000);
}

function foxModeReadFloorMs(force = false) {
    const configured = Math.max(FOX_MODE_FLOOR_MS, (Number(foxRefreshInterval) || 600) * 1000);
    return force ? Math.min(configured, FOX_MODE_FORCE_FLOOR_MS) : configured;
}

async function fetchCurrentWorkMode(forceModeUpdate = false) {
    if (!globalGasUrl || !globalFoxSN) return null;
    const path = '/op/v0/device/setting/get';
    const realPath = '/op/v0/device/real/query';
    try {
        const payload = { url: `https://www.foxesscloud.com${path}`, headers: getFoxHeaders(path), body: { sn: globalFoxSN, key: "WorkMode" } };
        const socPayload = { url: `https://www.foxesscloud.com${realPath}`, headers: getFoxHeaders(realPath), body: { sn: globalFoxSN, variables: ["SoC", "pvPower", "loadsPower", "gridConsumptionPower", "feedinPower", "batChargePower", "batDischargePower", "batTemperature", "ambientTemperation"] } };
        
        let data = { errno: -1 };
        const nowMs = Date.now();
        
        // One budget covers the mode read and the telemetry read that follows it.
        // A forced read stays two minutes apart, so a busy dashboard cannot spend the allowance.
        const modeFloorMs = foxModeReadFloorMs(forceModeUpdate);
        const modeCacheFresh = window.lastModeFetchTime && (nowMs - window.lastModeFetchTime) < modeFloorMs;
        if (!modeCacheFresh) {
            incrementFoxApi(); // Count mode call
            data = await fetchJson(globalGasUrl, { method: 'POST', body: JSON.stringify(payload) });
            if (data.errno === 0) {
                window.lastModeFetchTime = nowMs;
                window.cachedModeValue = data.result?.value;
            }
        } else {
            data = { errno: 0, result: { value: window.cachedModeValue } };
        }

        // The Pi worker publishes cached telemetry every five seconds. The browser also reuses
        // the sample behind a cached mode read, so the pair costs at most two calls per budget.
        const sampleAt = window.lastFoxTelemetryUpdate ? Date.parse(window.lastFoxTelemetryUpdate) : 0;
        const publishedSampleFresh = window.linuxRuntime && sampleAt && (nowMs - sampleAt) < FOX_MODE_FORCE_FLOOR_MS;
        const reuseSample = window.lastFoxTelemetry && (publishedSampleFresh || (modeCacheFresh && sampleAt));
        let socData;
        if (reuseSample) {
            socData = {
                errno: 0,
                _fetchedAt: sampleAt,
                result: [{ datas: Object.entries(window.lastFoxTelemetry).map(([variable, value]) => ({ variable, value })) }]
            };
        } else {
            incrementFoxApi(); // Count the telemetry call.
            socData = await fetchJson(globalGasUrl, { method: 'POST', body: JSON.stringify(socPayload) });
        }
        
        if (data.errno !== 0 || !data.result) throw new Error(`FoxESS mode request failed (code ${data.errno}).`);
        if (socData.errno !== 0 || !Array.isArray(socData.result?.[0]?.datas)) throw new Error(`FoxESS telemetry request failed (code ${socData.errno}).`);
        let batterySoc = null;
        if (socData.errno === 0 && socData.result && socData.result[0] && socData.result[0].datas) {
            const d = socData.result[0].datas;
            const values = Object.fromEntries(d.map(row => [row.variable, row.value]));
            batterySoc = applyFoxTelemetry(values, 'rest', new Date(socData._fetchedAt || Date.now()).toISOString());
        }
        
        if (data.errno === 0 && data.result) {
            window.baseFoxWorkMode = data.result.value || "Unknown";
            localWorkModeState = getEffectiveFoxWorkMode(window.baseFoxWorkMode);
            
            updateModeBadge(localWorkModeState, batterySoc);
            const fbBadge = document.getElementById('fox-api-badge');
            const fbText = document.getElementById('fox-api-text');
            if (fbText) fbText.textContent = "🟢 API CONNECTED";
            if (fbBadge) fbBadge.className = "badge off-peak countdown-border";
            window.integrationMonitor?.success('foxess', 'mode-data');
            return localWorkModeState;
        }
    } catch (e) { window.integrationMonitor?.failure('foxess', 'mode-data', e); console.warn("Fox API Error", e); }
    return null;
}

function updateModeBadge(mode, soc = null) {
    const modeBadge = document.getElementById('current-work-mode');
    if (!modeBadge) return;
    let text = mode;
    if (mode === 'SelfUse') text = 'SELF-USE';
    else if (mode === 'ForceCharge') text = 'FORCED CHARGE';
    
    if (soc !== null) text += ` | ${formatTelemetryNumber(soc)}%`;
    modeBadge.textContent = text;
    
    if (mode === 'ForceCharge') modeBadge.className = 'badge live';
    else if (mode === 'SelfUse') modeBadge.className = 'badge peak';
    else modeBadge.className = 'badge neutral';
    renderProtectionOverview();
}

window.activeFoxGroups = [];

function formatDashboardTime(value) {
    return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getDispatchSyncUiState() {
    if (!window.linuxRuntime || window.linuxRole === 'worker') return null;
    const snapshot = normalizeLinuxDispatchSnapshot(window.linuxDispatchSnapshot || {});
    const states = {
        waiting: { label: 'WAITING FOR WORKER', className: 'badge neutral', rowTag: 'WAITING' },
        syncing: { label: 'SYNCING FOXESS', className: 'badge peak', rowTag: 'SYNCING' },
        partial: { label: 'PERIODS QUEUED', className: 'badge peak', rowTag: 'PARTIAL' },
        confirmed: { label: 'FOXESS CONFIRMED', className: 'badge off-peak', rowTag: 'CONFIRMED' },
        failed: { label: 'FOXESS SYNC FAILED', className: 'badge peak', rowTag: 'FAILED' },
        disabled: { label: 'SYNC DISABLED', className: 'badge neutral', rowTag: 'NOT ENABLED' }
    };
    return { ...states[snapshot.status], ...snapshot };
}

function renderDispatchScheduleList(dispatches = window.currentDispatches || []) {
    const container = document.getElementById('ui-dispatches-list');
    if (!container) return;
    const sync = getDispatchSyncUiState();
    const dispatchHtml = dispatches.length
        ? dispatches.map(dispatch => `<div style="padding: 0.5rem 0.75rem; background: #e0f2fe; border: 1px solid #7dd3fc; border-radius: 8px; margin-bottom: 0.5rem; color: #0369a1; font-size: 0.9rem; font-weight: 600;">⚡ ${formatDashboardTime(dispatch.startDt)} - ${formatDashboardTime(dispatch.endDt)}</div>`).join('')
        : '<div style="color: var(--text-muted); font-size: 0.9rem; text-align: center; padding: 1rem 0;">No smart dispatches scheduled right now.</div>';
    container.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; margin-bottom: 1rem;">
            <h4 style="margin: 0; font-size: 0.95rem; color: var(--text-main);">📅 Worker schedule</h4>
            ${sync ? `<span class="${sync.className}">${escapeHtml(sync.label)}</span>` : ''}
        </div>
        ${dispatchHtml}
    `;
}

function getDirectionalPower(positive, negative, positiveLabel, negativeLabel, zeroLabel) {
    const valid = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
    if (valid(positive) && Number(positive) > 0) return {power:Number(positive),direction:positiveLabel};
    if (valid(negative) && Number(negative) > 0) return {power:Number(negative),direction:negativeLabel};
    if (valid(positive) && valid(negative)) return {power:0,direction:zeroLabel};
    return {power:null,direction:''};
}

function renderProtectionOverview(now = new Date()) {
    const stateBadge = document.getElementById('protection-state');
    const stateMessage = document.getElementById('protection-message');
    const dynamicList = document.getElementById('overview-dynamic-schedules');
    const foxList = document.getElementById('overview-fox-schedules');
    if (!stateBadge || !stateMessage || !dynamicList || !foxList) return;

    const dispatches = (window.currentDispatches || [])
        .filter(dispatch => new Date(dispatch.endDt) > now)
        .sort((a, b) => new Date(a.startDt) - new Date(b.startDt));
    const activeDispatch = dispatches.find(dispatch => new Date(dispatch.startDt) <= now && new Date(dispatch.endDt) > now);
    const effectiveMode = getEffectiveFoxWorkMode(window.baseFoxWorkMode || localWorkModeState, now);
    const forceChargeActive = effectiveMode === 'ForceCharge';
    const sync = getDispatchSyncUiState();

    if (window.automationControl?.isPaused()) {
        stateBadge.textContent = 'PAUSED'; stateBadge.className = 'badge peak';
        stateMessage.textContent = 'App schedule control is paused. Use the FoxESS app for temporary settings. Monitoring continues.';
    } else if (sync?.status === 'waiting') {
        stateBadge.textContent = 'WAITING';
        stateBadge.className = 'badge neutral';
        stateMessage.textContent = `Waiting for the ${window.desktopRuntime ? 'desktop' : 'Pi'} worker to publish and verify the authoritative Octopus Smart Dispatch schedule.`;
    } else if (sync?.status === 'syncing') {
        stateBadge.textContent = 'SYNCING';
        stateBadge.className = 'badge peak';
        stateMessage.textContent = 'A new Octopus Smart Dispatch was detected. FoxESS is being programmed now; battery protection is not confirmed yet.';
    } else if (sync?.status === 'partial') {
        stateBadge.textContent = 'PERIODS QUEUED';
        stateBadge.className = 'badge pending';
        stateMessage.textContent = 'Loaded periods confirmed by FoxESS. Later periods are queued.';
    } else if (sync?.status === 'failed') {
        stateBadge.textContent = 'SYNC FAILED';
        stateBadge.className = 'badge peak';
        stateMessage.textContent = `FoxESS did not confirm the worker schedule. Battery protection is not guaranteed${sync.error ? `: ${sync.error}` : '.'}`;
    } else if (sync?.status === 'disabled' && dispatches.length > 0) {
        stateBadge.textContent = 'NOT PROTECTED';
        stateBadge.className = 'badge neutral';
        stateMessage.textContent = 'Octopus Smart Dispatch synchronization is disabled, so FoxESS protection has not been applied.';
    } else if (activeDispatch && forceChargeActive && (!sync || sync.status === 'confirmed')) {
        stateBadge.textContent = 'PROTECTED';
        stateBadge.className = 'badge off-peak';
        stateMessage.textContent = 'The worker confirmed the schedule and FoxESS is in Forced Charge, so the solar battery is protected from the EV load.';
    } else if (activeDispatch) {
        stateBadge.textContent = 'CHECK FOXESS';
        stateBadge.className = 'badge peak';
        stateMessage.textContent = `EV charging is active but the effective FoxESS mode is ${effectiveMode || 'unknown'}. Forced Charge should be active now.`;
    } else if (dispatches.length > 0) {
        stateBadge.textContent = sync?.status === 'confirmed' ? 'CONFIRMED' : 'SCHEDULED';
        stateBadge.className = sync?.status === 'confirmed' ? 'badge off-peak' : 'badge live';
        stateMessage.textContent = sync?.status === 'confirmed'
            ? `The ${window.desktopRuntime ? 'desktop' : 'Pi'} worker applied this exact Octopus schedule and confirmed it through the FoxESS REST scheduler readback.`
            : 'The next Octopus dynamic charge is scheduled. Confirm the FoxESS Forced Charge period below covers the same time.';
    } else {
        stateBadge.textContent = 'STANDBY';
        stateBadge.className = 'badge neutral';
        stateMessage.textContent = 'No upcoming Octopus dynamic charge is currently reported. FoxESS can remain in its normal scheduled mode.';
    }

    dynamicList.innerHTML = dispatches.length
        ? dispatches.map(dispatch => {
            const active = new Date(dispatch.startDt) <= now && new Date(dispatch.endDt) > now;
            const tag = sync ? sync.rowTag : (active ? 'ACTIVE' : 'UPCOMING');
            return `<div class="overview-schedule-row ${active ? 'active' : ''}">
                <span><strong>${active ? 'Charging now' : 'Dynamic charge'}</strong><small>${formatDashboardTime(dispatch.startDt)} – ${formatDashboardTime(dispatch.endDt)}</small></span>
                <span class="overview-schedule-tag">${escapeHtml(tag)}</span>
            </div>`;
        }).join('')
        : '<div class="overview-empty">No dynamic charge schedule.</div>';

    const groups = (window.activeFoxGroups || []).filter(isActiveFoxSchedule);
    foxList.innerHTML = groups.length
        ? groups.map(group => {
            const active = isFoxScheduleActiveAt(group, now);
            const sources = getAutomationSourcesForGroup(group, now);
            const mode = group.workMode === 'ForceCharge'
                ? getForceChargeOverviewLabel(sources)
                : (group.workMode === 'ForceDischarge' ? 'Force Discharge' : 'Self-Use');
            return `<div class="overview-schedule-row ${active ? 'active' : ''}">
                <span><strong>${escapeHtml(mode)}</strong><small>${String(group.startHour).padStart(2, '0')}:${String(group.startMinute).padStart(2, '0')} – ${String(group.endHour).padStart(2, '0')}:${String(group.endMinute).padStart(2, '0')}</small></span>
                <span class="overview-schedule-tag">${active ? 'NOW' : 'SET'}</span>
            </div>`;
        }).join('')
        : '<div class="overview-empty">No active FoxESS mode schedules.</div>';

    const telemetry = window.lastFoxTelemetry || {};
    const setMetric = (id, value, suffix = '') => {
        const element = document.getElementById(id);
        if (element) {
            const formatted = formatTelemetryNumber(value);
            element.textContent = formatted === '--' ? '--' : `${formatted}${suffix}`;
        }
    };
    setMetric('overview-solar-power', telemetry.pvPower, ' kW');
    setMetric('overview-home-load', telemetry.loadsPower, ' kW');
    const grid = getDirectionalPower(telemetry.gridConsumptionPower, telemetry.feedinPower, 'import', 'export', 'balanced');
    setMetric('overview-grid-power', grid.power, ` kW ${grid.direction}`);
    const battery = getDirectionalPower(telemetry.batChargePower, telemetry.batDischargePower, 'charge', 'discharge', 'idle');
    setMetric('overview-battery-power', battery.power, ` kW ${battery.direction}`);
    setMetric('overview-battery-soc', telemetry.SoC, '%');
}

const wait = (milliseconds) => new Promise(resolve => setTimeout(resolve, milliseconds));

function isFoxScheduleActiveAt(group, now = new Date()) {
    if (!isActiveFoxSchedule(group)) return false;
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const startMinutes = Number(group.startHour) * 60 + Number(group.startMinute);
    let endMinutes = Number(group.endHour) * 60 + Number(group.endMinute);
    if (endMinutes === 0 && startMinutes > 0) endMinutes = 1440;
    if (endMinutes === 1439) endMinutes = 1440;
    if (endMinutes > startMinutes) {
        return currentMinutes >= startMinutes && currentMinutes < endMinutes;
    }
    if (endMinutes < startMinutes) {
        return currentMinutes >= startMinutes || currentMinutes < endMinutes;
    }
    return false;
}

function getActiveFoxScheduleAt(now = new Date()) {
    const active = (window.activeFoxGroups || []).filter(group => isFoxScheduleActiveAt(group, now));
    return active.find(group => group.workMode === 'ForceCharge')
        || active.find(group => group.workMode === 'ForceDischarge')
        || active[0]
        || null;
}

function getEffectiveFoxWorkMode(baseMode = "Unknown", now = new Date()) {
    // FoxESS reports the inverter's base WorkMode (often SelfUse) even while
    // the scheduler is actively forcing charge or discharge. The scheduler is
    // therefore the authoritative source for the effective mode at this time.
    return getActiveFoxScheduleAt(now)?.workMode || baseMode || "Unknown";
}

function toggleDashboardAccountVisibility() {
    const value = document.getElementById('dashboard-account-number');
    const button = document.getElementById('dashboard-account-toggle');
    if (!value || !button) return;
    const isHidden = button.textContent === 'Show';
    value.textContent = isHidden ? (window.dashboardAccountNumber || '') : '••••••••';
    button.textContent = isHidden ? 'Hide' : 'Show';
}

// errno 40404 reports either the daily call allowance or the per-interface frequency limit.
function isFoxRateLimitBody(result) {
    if (Number(result?.errno) === FOX_RATE_LIMIT_ERRNO) return true;
    const rejected = result?.errno !== undefined && Number(result.errno) !== 0;
    return rejected
        && /too many attempts|request exceeds the limit|rate.?limit|allowance|quota/i.test(String(result?.msg || ''));
}

function foxRetryAfterMs(response) {
    const seconds = Number(response?.headers?.get?.('retry-after'));
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

// One cooldown is shared by every schedule writer in this browser session.
function noteFoxRateLimit(retryAfterMs = 0) {
    const until = Date.now() + Math.max(FOX_RATE_LIMIT_BACKOFF_MS, Number(retryAfterMs) || 0);
    window.foxRateLimitedUntil = Math.max(Number(window.foxRateLimitedUntil) || 0, until);
    return window.foxRateLimitedUntil;
}

function foxRateLimitActive(now = Date.now()) {
    return now < (Number(window.foxRateLimitedUntil) || 0);
}

function foxScheduleWindow(group) {
    const start = Number(group?.startHour || 0) * 60 + Number(group?.startMinute || 0);
    let end = Number(group?.endHour || 0) * 60 + Number(group?.endMinute || 0);
    if (end === 0) end = 1440;
    return { start, end };
}

// An overnight period repeats every day, so it covers two windows in one day.
function foxScheduleWindows(group) {
    const { start, end } = foxScheduleWindow(group);
    if (start < end) return [{ start, end }];
    if (end === start) return [];
    return [{ start, end: 1440 }, { start: 0, end }];
}

// Include every control the automation sends to FoxESS.
function foxScheduleSettingsKey(group) {
    const mode = group.workMode;
    const cutoff = mode === 'ForceCharge' ? getScheduleCutoffMode(group) : '';
    const param = key => group.extraParam?.[key] ?? group[key] ?? '';
    const defaultSoc = mode === 'ForceCharge' ? 100 : mode === 'ForceDischarge' ? 11 : '';
    const soc = param('fdSoc');
    const settings = mode === 'SelfUse' ? [] : [soc === '' ? defaultSoc : soc, param('minSocOnGrid'), param('fdPwr')];
    return [mode, cutoff, ...settings].join(':');
}

// Merge each settings class into disjoint minute ranges. Adjacent equal periods merge.
function foxScheduleCoveredMinutes(groups) {
    const classes = new Map();
    for (const group of (groups || []).filter(isActiveFoxSchedule)) {
        const key = foxScheduleSettingsKey(group);
        const spans = classes.get(key) || [];
        spans.push(...foxScheduleWindows(group));
        classes.set(key, spans);
    }
    for (const [key, spans] of classes) {
        spans.sort((first, second) => first.start - second.start);
        const merged = [];
        for (const span of spans) {
            const last = merged[merged.length - 1];
            if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
            else merged.push({ ...span });
        }
        classes.set(key, merged);
    }
    return classes;
}

// True when every requested minute already sits in a stored period at the same settings.
function foxScheduleCovers(outerGroups, innerGroups) {
    const covered = foxScheduleCoveredMinutes(outerGroups);
    return (innerGroups || []).filter(isActiveFoxSchedule).every(inner => {
        const spans = covered.get(foxScheduleSettingsKey(inner)) || [];
        return foxScheduleWindows(inner).every(target =>
            spans.some(span => span.start <= target.start && span.end >= target.end));
    });
}

// Both directions must cover. A stored period outside the plan forces a rewrite.
function foxSchedulesBehaveEquivalent(existingGroups, targetGroups) {
    return foxScheduleCovers(existingGroups, targetGroups) && foxScheduleCovers(targetGroups, existingGroups);
}

function isActiveFoxSchedule(group) {
    const remaining = group?.isRemainMode ?? group?.extraParam?.isRemainMode;
    if (
        !group ||
        [true, 1, '1', 'true'].includes(remaining) ||
        group.enable === 0 ||
        group.enable === false ||
        group.enable === "0" ||
        group.enable === "false"
    ) return false;
    const isDisabledPadding =
        group.workMode === 'SelfUse' &&
        Number(group.startHour) === 0 && Number(group.startMinute) === 0 &&
        Number(group.endHour) === 0 && Number(group.endMinute) === 0;
    return !isDisabledPadding;
}

function getScheduleCutoffMode(group) {
    const mode = group.extraParam?.secondWorkMode ?? group.secondWorkMode;
    return typeof mode === 'string' && mode ? mode : 'Standby';
}

function reportsBackupCutoff(result) {
    const properties = Object.entries(result.properties || {});
    const modes = properties.find(([name]) => name.toLowerCase() === 'secondworkmode')?.[1]?.enumList;
    if (Array.isArray(modes)) return modes.includes('Backup');
    return result.groups.some(group => isActiveFoxSchedule(group) && group.workMode === 'ForceCharge' &&
        getScheduleCutoffMode(group) === 'Backup');
}

function scheduleFingerprint(groups, manual = false) {
    return (groups || [])
        .filter(isActiveFoxSchedule)
        .map(group => {
            const times = [group.startHour, group.startMinute, group.endHour, group.endMinute];
            if (!manual) return [...times, foxScheduleSettingsKey(group)].join(':');
            const mode = group.workMode;
            const defaultSoc = mode === 'ForceCharge' ? 100 : mode === 'ForceDischarge' ? 11 : '';
            const soc = mode === 'SelfUse' ? '' : group.extraParam?.fdSoc ?? group.fdSoc ?? defaultSoc;
            return [...times, mode, soc, mode === 'ForceCharge' ? getScheduleCutoffMode(group) : ''].join(':');
        })
        .sort()
        .join('|');
}

async function fetchFoxSchedules({ expectedGroups = null, attempts = 1, refreshMode = true, freshSchedule = false, manual = false } = {}) {
    if (!globalGasUrl || !globalFoxSN) return [];
    const path = '/op/v3/device/scheduler/get';
    for (let attempt = 1; attempt <= attempts; attempt++) {
        let stoppedByRateLimit = false;
        try {
            const payload = { url: `https://www.foxesscloud.com${path}`, headers: getFoxHeaders(path), body: { deviceSN: globalFoxSN }, readback: expectedGroups !== null };
            if (freshSchedule) payload.freshSchedule = true;
            incrementFoxApi();
            const options = { method: 'POST', body: JSON.stringify(payload) };
            if (freshSchedule && window.linuxRole === 'worker') options.headers = { 'X-Octopus-Worker': '1' };
            const data = await fetchJson(globalGasUrl, options);
        
            const container = document.getElementById('fox-active-schedules');
            if (data.errno === 0 && Array.isArray(data.result?.groups)) {
                window.lastFoxScheduleReadAt = Number(data._fetchedAt) || Date.now();
                window.foxCutoffBackupSupported = reportsBackupCutoff(data.result);
                window.activeFoxGroups = data.result.groups.filter(isActiveFoxSchedule);
                localWorkModeState = getEffectiveFoxWorkMode(window.baseFoxWorkMode || localWorkModeState);
                updateModeBadge(localWorkModeState, window.lastFoxTelemetry?.SoC ?? null);
                renderProtectionOverview();
            if (window.activeFoxGroups.length === 0) {
                container.innerHTML = '<div style="text-align: center; padding: 0.5rem 0;">No schedules currently set.</div>';
            } else {
                container.innerHTML = window.activeFoxGroups.map((g, i) => {
                    let originLabel = g.workMode === 'ForceCharge' ? 'FORCED CHARGE' : (g.workMode === 'ForceDischarge' ? 'FORCE DISCHARGE' : (g.workMode === 'SelfUse' ? 'SELF-USE' : g.workMode));
                    let detailLabel = "";
                    let badgeColor = g.workMode === 'ForceDischarge' ? '#ef4444' : "var(--fox-orange)";

                    if (g.workMode === 'ForceCharge') {
                        let isDispatch = false;
                        const gStartMins = g.startHour * 60 + g.startMinute;
                        let gEndMins = g.endHour * 60 + g.endMinute;
                        if (gEndMins === 0) gEndMins = 1440;
                        
                        if (window.currentDispatches) {
                            isDispatch = window.currentDispatches.some(d => {
                                const dsMins = new Date(d.startDt).getHours() * 60 + new Date(d.startDt).getMinutes();
                                let deMins = new Date(d.endDt).getHours() * 60 + new Date(d.endDt).getMinutes();
                                if (deMins === 0 && new Date(d.endDt) > new Date(d.startDt)) deMins = 1440;
                                return Math.max(gStartMins, dsMins) < Math.min(gEndMins, deMins);
                            });
                        }
                        
                        const sources = getAutomationSourcesForGroup(g, new Date());
                        const sourceLabels = [];
                        if (sources.includes('dispatch') || (isDispatch && !sources.includes('weekly'))) sourceLabels.push('⚡ Smart Dispatch');
                        if (sources.includes('weekly')) sourceLabels.push('📅 Weekly Schedule');
                        if (sources.includes('price') && !sources.includes('weekly')) sourceLabels.push('🎯 Target Price');
                        const subText = sourceLabels.join(' + ') || '⚙️ Manual Schedule';
                        const soc = g.fdSoc || g.extraParam?.fdSoc || 100;
                        
                        detailLabel = `<span style="color: var(--text-muted); font-size: 0.8rem; font-weight: normal; margin-left: 4px;">(${subText} | Max SOC: ${soc}% | After cut-off: ${escapeHtml(getScheduleCutoffMode(g))})</span>`;
                    } else if (g.workMode === 'ForceDischarge') {
                        const soc = g.fdSoc || g.extraParam?.fdSoc || 11;
                        const sources = getAutomationSourcesForGroup(g, new Date());
                        const sourceLabels = [];
                        if (sources.includes('dischargeSchedule')) sourceLabels.push('📅 Discharge Schedule');
                        if (sources.includes('export')) sourceLabels.push('📤 Export Price');
                        detailLabel = `<span style="color: #ef4444; font-size: 0.8rem; font-weight: 600; margin-left: 4px;">(${sourceLabels.join(' + ') || '📤 Export Mode'} | Min SOC: ${soc}%)</span>`;
                    }

                    const borderStyle = i === window.activeFoxGroups.length - 1 ? 'none' : '1px solid var(--border)';
                    return `
                    <div style="display: flex; justify-content: space-between; align-items: center; background: transparent; padding: 0.5rem 0; border-bottom: ${borderStyle};">
                        <span style="font-weight: 600; color: var(--text-main);">
                            <span style="color: ${badgeColor};">${originLabel}</span> | 
                            ${String(g.startHour).padStart(2,'0')}:${String(g.startMinute).padStart(2,'0')} - ${String(g.endHour).padStart(2,'0')}:${String(g.endMinute).padStart(2,'0')}
                            ${detailLabel}
                        </span>
                        <button onclick="deleteFoxSchedule(${i})" style="width: auto; padding: 0.3rem 0.8rem; background: #ef4444; border-radius: 4px; font-size: 0.75rem;">Delete</button>
                    </div>
                `}).join('');
            }
            } else {
                throw Object.assign(new Error(data.msg || 'FoxESS did not return scheduler groups'),
                    { rateLimited: isFoxRateLimitBody(data) });
            }

            const schedulesMatch = expectedGroups === null || (manual
                ? scheduleFingerprint(window.activeFoxGroups, true) === scheduleFingerprint(expectedGroups, true)
                : foxSchedulesBehaveEquivalent(window.activeFoxGroups, expectedGroups));
            if (!schedulesMatch && attempt === attempts) throw new Error('FoxESS did not confirm the updated schedules');
            if (schedulesMatch) {
                window.integrationMonitor?.success('foxess', 'schedule-readback');
                if (refreshMode) await fetchCurrentWorkMode(true);
                return window.activeFoxGroups;
            }
        } catch (e) {
            console.warn(`Fetch Schedule Error (attempt ${attempt}/${attempts})`, e);
            stoppedByRateLimit = e?.rateLimited === true;
            // A rate limit does not clear between fast readbacks.
            if (attempt === attempts || stoppedByRateLimit) {
                window.integrationMonitor?.failure('foxess', 'schedule-readback', e);
                if (expectedGroups !== null || freshSchedule) throw e;
                return window.activeFoxGroups;
            }
        }

        if (!stoppedByRateLimit) await wait(1000 * attempt);
    }

    return window.activeFoxGroups;
}

function closeModal() {
    document.getElementById('custom-modal').style.display = 'none';
}

function deleteFoxSchedule(index) {
    scheduleToDelete = index;
    document.getElementById('custom-modal').style.display = 'flex';
    
    document.getElementById('confirm-delete-btn').onclick = async () => {
        const btn = document.getElementById('confirm-delete-btn');
        btn.textContent = 'Deleting...';
        btn.disabled = true;
        
        const remainingGroups = window.activeFoxGroups.filter((_, index) => index !== scheduleToDelete);
        try {
            await pushGroupsToFoxESS(remainingGroups);
            closeModal();
        } catch (error) {
            showToast(`Schedule deletion failed: ${error.message}`);
        } finally {
            btn.textContent = 'Delete';
            btn.disabled = false;
        }
    };
}

function prepareFoxSchedulePayload(groups) {
    const requestedGroups = (groups || []).filter(isActiveFoxSchedule);
    const activeGroups = requestedGroups.slice(0, 5).map(group => ({ ...group, enable: 1 }));
    const droppedCount = Math.max(0, requestedGroups.length - activeGroups.length);
    const paddedGroups = activeGroups.map(({ extraParam, ...wire }) => {
        if (extraParam) {
            const { schSource, schSources, ...parameters } = extraParam;
            if (Object.keys(parameters).length) wire.extraParam = parameters;
        }
        return wire;
    });
    while (paddedGroups.length < 5) {
        paddedGroups.push({
            startHour: 0,
            startMinute: 0,
            endHour: 0,
            endMinute: 0,
            workMode: 'SelfUse',
            enable: 0
        });
    }
    return { activeGroups, paddedGroups, droppedCount };
}

function getWeeklyForceConfig() {
    return {
        enabled: document.getElementById('toggle-weekly-force')?.checked === true,
        startTime: document.getElementById('weekly-force-start')?.value || '',
        endTime: document.getElementById('weekly-force-end')?.value || '',
        days: Array.from(document.querySelectorAll('input[name="weekly-force-day"]:checked')).map(input => Number(input.value))
    };
}

function getWeeklyDischargeConfig() {
    return {
        enabled: document.getElementById('toggle-weekly-discharge')?.checked === true,
        startTime: document.getElementById('weekly-discharge-start')?.value || '',
        endTime: document.getElementById('weekly-discharge-end')?.value || '',
        days: Array.from(document.querySelectorAll('input[name="weekly-discharge-day"]:checked')).map(input => Number(input.value))
    };
}

function getWeeklyModePeriods(config, now, workMode, source, fdSoc) {
    const selectedDays = Array.isArray(config?.days) ? config.days : [];
    const isTime = value => /^\d\d:\d\d$/.test(value || '');
    if (!config?.enabled || !isTime(config.startTime) || !isTime(config.endTime)) return [];

    const [startHour, startMinute] = config.startTime.split(':').map(Number);
    const [endHour, endMinute] = config.endTime.split(':').map(Number);
    const startMinutes = startHour * 60 + startMinute;
    const endMinutes = endHour * 60 + endMinute;
    if (startMinutes === endMinutes) return [];

    const currentDay = now.getDay();
    const previousDay = (currentDay + 6) % 7;
    const makePeriod = (sHour, sMinute, eHour, eMinute) => ({
        startHour: sHour,
        startMinute: sMinute,
        endHour: eHour,
        endMinute: eMinute,
        workMode,
        extraParam: { schSource: source, fdSoc }
    });

    if (startMinutes < endMinutes) {
        return selectedDays.includes(currentDay) ? [makePeriod(startHour, startMinute, endHour, endMinute)] : [];
    }

    // FoxESS schedules do not understand weekdays or overnight ranges. Split an
    // overnight rule into today's carry-over and tonight's period explicitly.
    const periods = [];
    if (endMinutes > 0 && selectedDays.includes(previousDay)) periods.push(makePeriod(0, 0, endHour, endMinute));
    if (selectedDays.includes(currentDay)) periods.push(makePeriod(startHour, startMinute, 23, 59));
    return periods;
}

function getWeeklyForcedChargePeriods(config, now = new Date(), fdSoc = 100) {
    return getWeeklyModePeriods(config, now, 'ForceCharge', 'weekly', fdSoc);
}

function getWeeklyForcedDischargePeriods(config, now = new Date(), fdSoc = 11) {
    return getWeeklyModePeriods(config, now, 'ForceDischarge', 'dischargeSchedule', fdSoc);
}

function getUpcomingSmartDispatches(dispatches, now = new Date(), horizonHours = 24) {
    const nowTime = now.getTime();
    const horizonTime = nowTime + horizonHours * 60 * 60 * 1000;

    return (dispatches || [])
        .map(dispatch => ({
            ...dispatch,
            start: new Date(dispatch.startDt),
            end: new Date(dispatch.endDt)
        }))
        .filter(dispatch =>
            Number.isFinite(dispatch.start.getTime())
            && Number.isFinite(dispatch.end.getTime())
            && dispatch.end > now
            && dispatch.start < horizonTime
        )
        .sort((a, b) => a.start - b.start);
}

function getRoundedSmartDispatchMinutes(startDt, endDt) {
    const start = new Date(startDt);
    const end = new Date(endDt);
    let startMinute = start.getHours() * 60 + start.getMinutes();
    let endMinute = end.getHours() * 60 + end.getMinutes();

    // Intelligent Octopus Go dispatches are half-hour charging slots, while
    // their reported timestamps may include odd minutes. Cover the complete
    // slot by rounding the start down and the end up to 30-minute boundaries.
    startMinute = Math.floor(startMinute / 30) * 30;
    endMinute = Math.ceil(endMinute / 30) * 30;
    if (endMinute === 0 && end.getTime() > start.getTime()) endMinute = 1440;

    return { startMinute, endMinute };
}

// The hardware uses civil minutes. A repeated hour must not become an overnight day.
function getSmartDispatchMinuteRanges(startDt, endDt, rounded = true) {
    const start = new Date(rounded ? Math.floor(new Date(startDt).getTime() / 1800000) * 1800000 : startDt);
    const end = new Date(rounded ? Math.ceil(new Date(endDt).getTime() / 1800000) * 1800000 : endDt);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || end - start > 90000000) return [];
    const first = start.getHours() * 60 + start.getMinutes();
    let last = end.getHours() * 60 + end.getMinutes();
    const sameDay = start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth() && start.getDate() === end.getDate();
    if (sameDay && last <= first) {
        const minutes = new Array(1440).fill(false);
        for (let instant = start.getTime(); instant < end.getTime(); instant += 60000) {
            const local = new Date(instant);
            minutes[local.getHours() * 60 + local.getMinutes()] = true;
        }
        const ranges = [];
        for (let i = 0; i < 1440;) {
            if (!minutes[i]) { i++; continue; }
            const from = i;
            while (i < 1440 && minutes[i]) i++;
            ranges.push([from, i]);
        }
        return ranges;
    }
    if (last === 0) last = 1440;
    return first < last ? [[first, last]] : [[first, 1440], [0, last]];
}

function resolveAutomationMinute(existingState, incomingState, options) {
    options = options || {};
    if (!incomingState) return existingState;
    if (incomingState.workMode !== 'ForceDischarge') return incomingState;
    if (existingState?.source === 'oneOff') return existingState;

    if (
        options.pauseDischargeDuringDispatch !== false
        && existingState?.workMode === 'ForceCharge'
        && existingState?.source === 'dispatch'
    ) return existingState;

    if (
        options.disableForcedChargeDuringDischarge === false
        && existingState?.workMode === 'ForceCharge'
    ) return existingState;

    return incomingState;
}

function getAutomationSourcesForGroup(group, now = new Date()) {
    const sources = new Set();
    const addSource = source => String(source || '').split('+').filter(Boolean).forEach(value => sources.add(value));
    addSource(group?.extraParam?.schSource || group?.schSource);

    const groupStart = group.startHour * 60 + group.startMinute;
    let groupEnd = group.endHour * 60 + group.endMinute;
    if (groupEnd === 0 || (group.endHour === 23 && group.endMinute === 59)) groupEnd = 1440;
    const overlaps = (start, end) => Math.max(groupStart, start) < Math.min(groupEnd, end);

    (window.lastAutomationGroups || []).forEach(localGroup => {
        if (localGroup.workMode !== group.workMode) return;
        const start = localGroup.startHour * 60 + localGroup.startMinute;
        let end = localGroup.endHour * 60 + localGroup.endMinute;
        if (end === 0 || (localGroup.endHour === 23 && localGroup.endMinute === 59)) end = 1440;
        if (overlaps(start, end)) addSource(localGroup.extraParam?.schSource || localGroup.schSource);
    });

    getWeeklyForcedChargePeriods(getWeeklyForceConfig(), now).forEach(period => {
        const start = period.startHour * 60 + period.startMinute;
        let end = period.endHour * 60 + period.endMinute;
        if (period.endHour === 23 && period.endMinute === 59) end = 1440;
        if (overlaps(start, end)) sources.add('weekly');
    });

    (window.currentDispatches || []).forEach(dispatch => {
        const startDate = new Date(dispatch.startDt);
        const endDate = new Date(dispatch.endDt);
        const start = startDate.getHours() * 60 + startDate.getMinutes();
        let end = endDate.getHours() * 60 + endDate.getMinutes();
        if (end === 0 && endDate > startDate) end = 1440;
        if (overlaps(start, end)) sources.add('dispatch');
    });

    getWeeklyForcedDischargePeriods(getWeeklyDischargeConfig(), now).forEach(period => {
        const start = period.startHour * 60 + period.startMinute;
        let end = period.endHour * 60 + period.endMinute;
        if (period.endHour === 23 && period.endMinute === 59) end = 1440;
        if (overlaps(start, end)) sources.add('dischargeSchedule');
    });

    return ['weekly', 'dispatch', 'price', 'export', 'dischargeSchedule'].filter(source => sources.has(source));
}

function getAutoResumeSource(sources, dispatchActiveNow = false) {
    if (dispatchActiveNow) return null;
    if (sources.includes('weekly')) return 'weekly';
    if (sources.includes('price')) return 'price';
    return null;
}

function getAutoResumeUntil(source, group, now = new Date(), weeklyConfig = null) {
    if (source === 'weekly') {
        const config = weeklyConfig || getWeeklyForceConfig();
        const [startHour, startMinute] = config.startTime.split(':').map(Number);
        const [endHour, endMinute] = config.endTime.split(':').map(Number);
        const startMinutes = startHour * 60 + startMinute;
        const endMinutes = endHour * 60 + endMinute;
        const nowMinutes = now.getHours() * 60 + now.getMinutes();
        const until = new Date(now.getFullYear(), now.getMonth(), now.getDate(), endHour, endMinute);
        if (startMinutes > endMinutes && nowMinutes >= startMinutes) until.setDate(until.getDate() + 1);
        return until;
    }

    let endMinutes = group.endHour * 60 + group.endMinute;
    const until = new Date(now.getFullYear(), now.getMonth(), now.getDate(), group.endHour, group.endMinute);
    if (endMinutes === 0 || (group.endHour === 23 && group.endMinute === 59)) until.setHours(24, 0, 0, 0);
    if (until <= now) until.setDate(until.getDate() + 1);
    return until;
}

function isScheduleMinuteSuppressed(fulfilledSchedule, ruleSource, minuteTime) {
    return Boolean(
        fulfilledSchedule &&
        fulfilledSchedule.source === ruleSource &&
        minuteTime < fulfilledSchedule.until
    );
}

function buildScheduleGroupsFromTimeline(timeline, minSoc, fdPwr, cutoffBackup = false) {
    const groups = [];
    let currentBlock = null;

    for (let i = 0; i <= 1440; i++) {
        const state = i < 1440 ? timeline[i] : null;

        if (!currentBlock && state) {
            currentBlock = { start: i, workMode: state.workMode, finalFdSoc: state.finalFdSoc, source: state.source, sources: new Set([state.source]) };
        } else if (currentBlock && (!state || state.workMode !== currentBlock.workMode || state.finalFdSoc !== currentBlock.finalFdSoc)) {
            groups.push({
                startHour: Math.floor(currentBlock.start / 60),
                startMinute: currentBlock.start % 60,
                endHour: i === 1440 ? 23 : Math.floor(i / 60),
                endMinute: i === 1440 ? 59 : i % 60,
                workMode: currentBlock.workMode,
                extraParam: {
                    ...(currentBlock.workMode === 'SelfUse' ? {} : {
                        minSocOnGrid: minSoc, fdPwr, fdSoc: currentBlock.finalFdSoc,
                        ...(cutoffBackup && currentBlock.workMode === 'ForceCharge' ? { secondWorkMode: 'Backup' } : {})
                    }),
                    schSources: [...currentBlock.sources],
                    schSource: currentBlock.source
                }
            });
            currentBlock = state
                ? { start: i, workMode: state.workMode, finalFdSoc: state.finalFdSoc, source: state.source, sources: new Set([state.source]) }
                : null;
        } else if (currentBlock && state) {
            currentBlock.sources.add(state.source);
        }
    }

    return groups;
}

// Project one calendar day so tomorrow's dispatch cannot affect today's identical clock time.
function rollingMinuteRanges(start, end, day, round = false) {
    const gap = 1800000;
    const first = round ? Math.floor(+start / gap) * gap : +start;
    const last = round ? Math.ceil(+end / gap) * gap : +end;
    const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    const tomorrow = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    const from = Math.max(first, +midnight), to = Math.min(last, +tomorrow);
    if (!(from < to)) return [];
    if (to === +tomorrow) {
        const clock = new Date(from);
        return [[clock.getHours() * 60 + clock.getMinutes(), 1440]];
    }
    return getSmartDispatchMinuteRanges(new Date(from), new Date(to), false);
}

function buildAutomationTimeline(now, options, rolling = false) {
    const {
        isAutoPrice, isAutoDispatch, isAutoExport, weeklyForce, weeklyDischarge, oneOff,
        automationDispatches, pauseDischargeDuringDispatch, disableForcedChargeDuringDischarge,
        applyLimit, targetSoc, applyDispatchLimit, dispatchSocLimit, minSoc
    } = options;
    // Create a 1440-minute timeline to resolve overlapping priorities beautifully
    const timeline = new Array(1440).fill(null);

    const fillTimeline = (startDt, endDt, mode, soc, ruleSource = null, conflictOptions = {}) => {
        const sMins = startDt.getHours() * 60 + startDt.getMinutes();
        let eMins = endDt.getHours() * 60 + endDt.getMinutes();

        if (eMins === 0 && endDt > startDt) eMins = 1440;
        if (rolling && ['weekly', 'dischargeSchedule'].includes(ruleSource) && eMins === 1439) eMins = 1440;

        const fill = (start, end) => {
            for (let i = start; i < end; i++) {
                // If Auto-Resume already finished this source, suppress only the
                // affected minutes. Higher-priority dispatch periods remain intact.
                if (mode === 'ForceCharge' && !options.cutoffBackup && window.fulfilledSchedule?.source === ruleSource) {
                    const minuteTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, i).getTime();
                    if (isScheduleMinuteSuppressed(window.fulfilledSchedule, ruleSource, minuteTime)) continue;
                }

                timeline[i] = resolveAutomationMinute(
                    timeline[i],
                    { workMode: mode, finalFdSoc: soc, source: ruleSource },
                    conflictOptions
                );
            }
        };

        if (['dispatch', 'price', 'export'].includes(ruleSource)) {
            const ranges = rolling
                ? rollingMinuteRanges(startDt, endDt, now, ruleSource === 'dispatch')
                : getSmartDispatchMinuteRanges(startDt, endDt, ruleSource === 'dispatch');
            for (const [start, end] of ranges) fill(start, end);
        } else if (sMins >= eMins && eMins !== 1440) { // Crosses midnight
            fill(sMins, 1440);
            if (eMins > 0) fill(0, eMins);
        } else {
            fill(sMins, eMins);
        }
    };

    // 1. Target Price Check (Lower priority - forms the base off-peak schedule)
    if (isAutoPrice && window.importRates?.length) {
        const threshold = parseFloat(document.getElementById('price-threshold').value || 0);
        const limitTime = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        let current = null;
        const soc = applyLimit ? targetSoc : 100;

        getTariffSlotsForDate(window.importRates, now)
            .filter(r => new Date(r.valid_to) > now && new Date(r.valid_from) <= limitTime && (rolling || new Date(r.valid_from).getDate() === now.getDate()))
            .sort((a,b) => new Date(a.valid_from) - new Date(b.valid_from))
            .forEach(r => {
                if (r.value_inc_vat <= threshold) {
                    if (!current) current = { start: new Date(r.valid_from), end: new Date(r.valid_to) };
                    else if (current.end.getTime() === new Date(r.valid_from).getTime()) current.end = new Date(r.valid_to);
                    else {
                        if(current.end > now) fillTimeline(current.start, current.end, "ForceCharge", soc, "price");
                        current = { start: new Date(r.valid_from), end: new Date(r.valid_to) };
                    }
                }
            });
        if (current && current.end > now) fillTimeline(current.start, current.end, "ForceCharge", soc, "price");
    }

    // Weekly forced charge runs even when Octopus tariff data is unavailable.
    const weeklyPeriods = getWeeklyForcedChargePeriods(weeklyForce, now, applyLimit ? targetSoc : 100);
    weeklyPeriods.forEach(weeklyPeriod => {
        fillTimeline(
            new Date(now.getFullYear(), now.getMonth(), now.getDate(), weeklyPeriod.startHour, weeklyPeriod.startMinute),
            new Date(now.getFullYear(), now.getMonth(), now.getDate(), weeklyPeriod.endHour, weeklyPeriod.endMinute),
            weeklyPeriod.workMode,
            weeklyPeriod.extraParam.fdSoc,
            weeklyPeriod.extraParam.schSource
        );
    });

    for (const slot of oneOff?.active || []) {
        const ranges = rolling
            ? rollingMinuteRanges(new Date(slot.start * 1000), new Date(slot.end * 1000), now)
            : window.oneOffCharge.ranges(slot, now.getTime() / 1000);
        for (const [start, end] of ranges) {
            for (let minute = start; minute < end; minute++) {
                timeline[minute] = { workMode: 'ForceCharge', finalFdSoc: applyLimit ? targetSoc : 100, source: 'oneOff' };
            }
        }
    }

    // 3. Dispatch Check (Higher priority - overrides target-price and weekly charge blocks)
    if (isAutoDispatch) {
        const soc = applyDispatchLimit ? dispatchSocLimit : 100;
        getUpcomingSmartDispatches(automationDispatches, rolling ? new Date(+now - 1800000) : now).forEach(dispatch => {
            fillTimeline(dispatch.start, dispatch.end, "ForceCharge", soc, "dispatch");
        });
    }

    const dischargeConflictOptions = {
        pauseDischargeDuringDispatch,
        disableForcedChargeDuringDischarge
    };

    // 4. Scheduled discharging can replace ordinary forced charging, while
    // Smart Dispatch remains protected when the default pause toggle is on.
    getWeeklyForcedDischargePeriods(weeklyDischarge, now, minSoc).forEach(dischargePeriod => {
        fillTimeline(
            new Date(now.getFullYear(), now.getMonth(), now.getDate(), dischargePeriod.startHour, dischargePeriod.startMinute),
            new Date(now.getFullYear(), now.getMonth(), now.getDate(), dischargePeriod.endHour, dischargePeriod.endMinute),
            dischargePeriod.workMode,
            dischargePeriod.extraParam.fdSoc,
            dischargePeriod.extraParam.schSource,
            dischargeConflictOptions
        );
    });

    // 5. Export-price discharging is independent of target-price charging.
    if (isAutoExport && window.exportRates?.length) {
        const expThreshold = parseFloat(document.getElementById('export-threshold').value || 99);
        const limitTime = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        let currentExp = null;

        getTariffSlotsForDate(window.exportRates, now)
            .filter(r => new Date(r.valid_to) > now && new Date(r.valid_from) <= limitTime && (rolling || new Date(r.valid_from).getDate() === now.getDate()))
            .sort((a,b) => new Date(a.valid_from) - new Date(b.valid_from))
            .forEach(r => {
                if (r.value_inc_vat >= expThreshold) {
                    if (!currentExp) currentExp = { start: new Date(r.valid_from), end: new Date(r.valid_to) };
                    else if (currentExp.end.getTime() === new Date(r.valid_from).getTime()) currentExp.end = new Date(r.valid_to);
                    else {
                        if(currentExp.end > now) fillTimeline(currentExp.start, currentExp.end, "ForceDischarge", minSoc, "export", dischargeConflictOptions);
                        currentExp = { start: new Date(r.valid_from), end: new Date(r.valid_to) };
                    }
                }
            });
        if (currentExp && currentExp.end > now) fillTimeline(currentExp.start, currentExp.end, "ForceDischarge", minSoc, "export", dischargeConflictOptions);
    }

    if (rolling) {
        const selfUse = { workMode: 'SelfUse', source: 'normal' };
        for (let minute = 0; minute < timeline.length; minute++) timeline[minute] ??= selfUse;
    }
    return timeline;
}

function prioritizeAutomationGroups(groups, now = new Date()) {
    const minute = now.getHours() * 60 + now.getMinutes();
    const rank = group => {
        const start = Number(group.startHour) * 60 + Number(group.startMinute);
        const active = isFoxScheduleActiveAt(group, now);
        const dispatch = group.extraParam?.schSources?.includes('dispatch') || group.extraParam?.schSource === 'dispatch';
        const oneOff = group.extraParam?.schSources?.includes('oneOff');
        return [dispatch ? 0 : oneOff ? 1 : 2, active ? 0 : 1, (start - minute + 1440) % 1440];
    };
    return [...groups].sort((a, b) => {
        const ar = rank(a), br = rank(b);
        return ar[0] - br[0] || ar[1] - br[1] || ar[2] - br[2];
    });
}

function selectRollingSchedule(today, tomorrow, now) {
    const startOf = group => group.startHour * 60 + group.startMinute;
    const endOf = group => group.endHour === 23 && group.endMinute === 59 ? 1440 : group.endHour * 60 + group.endMinute;
    const endAt = minute => {
        const first = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, minute);
        const repeat = new Date(+first + 3600000);
        return +repeat > +first && repeat.getHours() === first.getHours() && repeat.getMinutes() === first.getMinutes()
            ? +repeat : +first;
    };
    const endsAt = endAt(1440);
    const upcoming = today.filter(group => endAt(endOf(group)) > +now);
    const groups = upcoming.slice(0, 5);
    const minute = now.getHours() * 60 + now.getMinutes();
    const nextDay = [];
    let boundary = upcoming.length ? endAt(endOf(upcoming[0])) : endsAt;
    for (const group of tomorrow) {
        if (groups.length + nextDay.length >= 5) break;
        const end = endOf(group);
        if (end > minute || endAt(end) > +now) {
            if (endAt(end) > +now) boundary = Math.min(boundary, endAt(end));
            break;
        }
        nextDay.push(group);
    }
    const tomorrowEnd = nextDay.length ? endOf(nextDay[nextDay.length - 1]) : 0;
    const selected = new Map(groups.map(group => {
        const start = Math.max(startOf(group), tomorrowEnd);
        return [group, { ...group, startHour: Math.floor(start / 60), startMinute: start % 60 }];
    }));
    const rows = today.map(group => ({
        start: startOf(group),
        end: endOf(group),
        mode: group.workMode,
        after: group.workMode === 'ForceCharge' ? getScheduleCutoffMode(group) : null,
        dispatch: group.extraParam?.schSources?.includes('dispatch') === true,
        state: endAt(endOf(group)) <= +now ? 'elapsed' : selected.has(group) ? 'pending' : 'queued'
    }));
    return {
        groups: [...selected.values(), ...nextDay], rows, endsAt, boundary,
        queued: upcoming.length > groups.length
    };
}

function renderRollingDayPlan(plan) {
    const panel = document.getElementById('rolling-day-plan');
    if (!panel) return;
    const status = document.getElementById('rolling-day-status');
    if (status) status.textContent = (plan?.backupUnavailable ??
        (window.foxCutoffBackupSupported === false && readStoredJson('foxAutomations', {}).chargeCutoffMode !== 'Standby'))
        ? 'FoxESS has not reported Backup support. Standby is used after charging cut-off.' : '';
    panel.hidden = !plan || plan.endsAt <= Date.now();
    if (panel.hidden) return;
    const rows = document.getElementById('rolling-day-rows');
    const time = minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    const modes = { ForceCharge: 'Force Charge', ForceDischarge: 'Force Discharge', SelfUse: 'Self-Use' };
    const states = { confirmed: 'REST confirmed', pending: 'Awaiting confirmation', elapsed: 'Elapsed', queued: 'Queued' };
    const items = plan.rows.map(row => {
        const item = document.createElement('div');
        item.className = 'overview-schedule-row';
        const label = document.createElement('span');
        const title = document.createElement('strong');
        const detail = document.createElement('small');
        const badge = document.createElement('span');
        badge.className = 'overview-schedule-tag';
        title.textContent = (modes[row.mode] || row.mode) + (row.dispatch ? ' · Smart Dispatch' : '');
        detail.textContent = `${time(row.start)}–${time(row.end)}${row.after ? ' · After cut-off: ' + row.after : ''}`;
        badge.textContent = states[row.state];
        label.append(title, detail);
        item.append(label, badge);
        return item;
    });
    rows.replaceChildren(...items);
}

function getForceChargeOverviewLabel(sources) {
    const hasDispatch = sources.includes('dispatch');
    if (hasDispatch && sources.includes('weekly')) return 'Smart Dispatch + Weekly Charge';
    if (hasDispatch && sources.includes('price')) return 'Smart Dispatch + Target Charge';
    if (hasDispatch) return 'Smart Dispatch';
    if (sources.includes('weekly')) return 'Weekly Forced Charge';
    if (sources.includes('price')) return 'Target-price Charge';
    return 'Forced Charge';
}

function finishFoxScheduleUpdate() {
    isCurrentlyUpdatingMode = false;
    if (!pendingAutomationEvaluation) return false;
    pendingAutomationEvaluation = false;
    setTimeout(() => { if (hasEnabledLocalAutomation()) evaluateLocalAutomations(null, true); }, 0);
    return true;
}

async function pushGroupsToFoxESS(groups, maxAttempts = 3, oneOff = null, rollingBoundary = null) {
    isCurrentlyUpdatingMode = true;
    const path = '/op/v3/device/scheduler/enable';
    const { activeGroups, paddedGroups, droppedCount } = prepareFoxSchedulePayload(groups);
    if (droppedCount > 0) {
        showToast(`FoxESS supports five active scheduler periods. The highest-priority five were applied; ${droppedCount} later period${droppedCount === 1 ? '' : 's'} could not be sent.`);
    }

    try {
        if (oneOff && oneOff.key !== piOneOffConfirmedKey) {
            if (oneOff.active.length) {
                piOneOffState = await requestPiOneOffCharge({ action: 'track', revision: oneOff.revision }, true);
            }
            const currentGroups = await fetchFoxSchedules({ refreshMode: false, freshSchedule: true });
            foxWriteNeedsReadback = false;
            if (foxSchedulesBehaveEquivalent(currentGroups, activeGroups)) {
                return { groups: activeGroups, droppedCount };
            }
        }
        const payload = {
            url: `https://www.foxesscloud.com${path}`,
            headers: getFoxHeaders(path),
            body: { deviceSN: globalFoxSN, isDefault: false, groups: paddedGroups }
        };

        let lastError = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            if (window.automationControl?.isPaused()) throw new Error('Automation is paused.');
            if (rollingBoundary && Date.now() >= rollingBoundary) {
                pendingAutomationEvaluation = true;
                throw new Error('A schedule period ended. Reconciliation queued.');
            }
            // A rate limit needs minutes, not another attempt in the same second.
            if (foxRateLimitActive()) {
                throw Object.assign(new Error('FoxESS rate limit reached. The next schedule write waits for the cooldown.'),
                    { rateLimited: true });
            }
            if (oneOff) {
                piOneOffState = await requestPiOneOffCharge(undefined, true);
                if (piOneOffPlan()?.key !== oneOff.key) throw new Error('The one-off window changed. Reconciliation queued.');
            }
            try {
                let current;
                if (foxWriteNeedsReadback) {
                    current = await fetchFoxSchedules({ refreshMode: false, freshSchedule: true });
                    foxWriteNeedsReadback = false;
                }
                // A pause or resume during the readback can invalidate this plan.
                if (window.automationControl?.isPaused() || automationResumePending || pendingAutomationEvaluation) {
                    throw new Error('Automation state changed. Reconciliation queued.');
                }
                if (current && foxSchedulesBehaveEquivalent(current, activeGroups)) return { groups: activeGroups, droppedCount };
                incrementFoxApi();
                foxWriteNeedsReadback = true;
                const data = await fetchJson(globalGasUrl, { method: 'POST', body: JSON.stringify(payload) });
                if (data.errno !== 0) {
                    if (Number.isFinite(Number(data.errno))) foxWriteNeedsReadback = false;
                    throw Object.assign(new Error(data.msg || `FoxESS API error ${data.errno}`),
                        { rateLimited: isFoxRateLimitBody(data) });
                }

                const refreshedGroups = await fetchFoxSchedules({
                    expectedGroups: activeGroups, attempts: 4, refreshMode: false, freshSchedule: true
                });
                if (!foxSchedulesBehaveEquivalent(refreshedGroups, activeGroups)) {
                    throw new Error('FoxESS did not confirm the updated schedules');
                }
                foxWriteNeedsReadback = false;
                if (window.automationControl?.isPaused() || automationResumePending || pendingAutomationEvaluation) {
                    throw new Error('Automation state changed. Reconciliation queued.');
                }
                window.v3SyncRetryCount = 0;
                return { groups: activeGroups, droppedCount };
            } catch (error) {
                lastError = error;
                window.v3SyncRetryCount = attempt;
                console.warn(`FoxESS schedule sync failed (attempt ${attempt}/${maxAttempts})`, error);
                if (error?.rateLimited === true || foxRateLimitActive() || window.automationControl?.isPaused()
                    || automationResumePending || pendingAutomationEvaluation) break;
                if (attempt < maxAttempts) await wait(FOX_WRITE_RETRY_BASE_MS * attempt);
            }
        }

        window.v3SyncRetryCount = 0;
        throw lastError || new Error('FoxESS schedule synchronization failed');
    } finally {
        finishFoxScheduleUpdate();
    }
}

function loadAutomations(minPrice, maxPrice) {
    const saved = JSON.parse(localStorage.getItem('foxAutomations') || '{}');
    
    // Load advanced V3 Hardware limits
    if (saved.targetSoc !== undefined) document.getElementById('target-soc-limit').value = saved.targetSoc;
    if (saved.applyLimit !== undefined) document.getElementById('toggle-soc-limit').checked = saved.applyLimit;
    const rollingControl = document.getElementById('toggle-rolling-schedule');
    if (rollingControl) rollingControl.checked = saved.rollingSchedule === true;
    const cutoffControl = document.getElementById('charge-cutoff-mode');
    if (cutoffControl) cutoffControl.value = saved.chargeCutoffMode === 'Standby' ? 'Standby' : 'Backup';
    if (saved.autoResume !== undefined) document.getElementById('toggle-auto-resume').checked = saved.autoResume;
    if (saved.minSoc !== undefined) document.getElementById('adv-min-soc').value = saved.minSoc;
    if (saved.fdPwr !== undefined) document.getElementById('adv-fd-pwr').value = saved.fdPwr;
    
    // Load discharge, dispatch SOC, and weekly scheduling parameters.
    if (saved.exportCheck !== undefined) document.getElementById('toggle-auto-export').checked = saved.exportCheck;
    if (saved.exportThreshold !== undefined) document.getElementById('export-threshold').value = saved.exportThreshold;
    document.getElementById('toggle-discharge-pause-dispatch').checked = saved.pauseDischargeDuringDispatch !== false;
    document.getElementById('toggle-discharge-overrides-charge').checked = saved.disableForcedChargeDuringDischarge !== false;
    if (saved.weeklyDischargeCheck !== undefined) document.getElementById('toggle-weekly-discharge').checked = saved.weeklyDischargeCheck;
    if (saved.weeklyDischargeStart) document.getElementById('weekly-discharge-start').value = saved.weeklyDischargeStart;
    if (saved.weeklyDischargeEnd) document.getElementById('weekly-discharge-end').value = saved.weeklyDischargeEnd;
    if (Array.isArray(saved.weeklyDischargeDays)) {
        document.querySelectorAll('input[name="weekly-discharge-day"]').forEach(input => {
            input.checked = saved.weeklyDischargeDays.includes(Number(input.value));
        });
    }
    if (saved.dispatchSocLimit !== undefined) document.getElementById('dispatch-soc-limit').value = saved.dispatchSocLimit;
    if (saved.applyDispatchLimit !== undefined) document.getElementById('toggle-dispatch-soc-limit').checked = saved.applyDispatchLimit;
    if (saved.weeklyForceCheck !== undefined) document.getElementById('toggle-weekly-force').checked = saved.weeklyForceCheck;
    if (saved.weeklyForceStart) document.getElementById('weekly-force-start').value = saved.weeklyForceStart;
    if (saved.weeklyForceEnd) document.getElementById('weekly-force-end').value = saved.weeklyForceEnd;
    if (Array.isArray(saved.weeklyForceDays)) {
        document.querySelectorAll('input[name="weekly-force-day"]').forEach(input => {
            input.checked = saved.weeklyForceDays.includes(Number(input.value));
        });
    }

    // Toggle borders on initial page load
    const blockUnified = document.getElementById('block-unified-auto');
    const autoPriceEl = document.getElementById('toggle-auto-price');
    const autoDispatchEl = document.getElementById('toggle-auto-dispatch');
    
    if (autoPriceEl) autoPriceEl.checked = saved.priceCheck || false;
    if (autoDispatchEl) autoDispatchEl.checked = saved.dispatchCheck || false;
    
    if (blockUnified) blockUnified.classList.toggle('block-countdown-octo', hasEnabledSmartChargingAutomation());
    document.getElementById('block-discharge-auto')?.classList.toggle('block-countdown-fox', hasEnabledSmartDischargingAutomation());

    let thresh = saved.threshold;
    if ((!thresh || thresh === "0") && minPrice !== undefined) {
        thresh = ((maxPrice + minPrice) / 2).toFixed(2); 
    }
    const threshEl = document.getElementById('price-threshold');
    if(threshEl) threshEl.value = thresh || "";
    previewDischargeTimes();
    applyDashboardSectionVisibility();
}

function hasEnabledSmartChargingAutomation() {
    return ['toggle-auto-price', 'toggle-auto-dispatch', 'toggle-weekly-force']
        .some(id => document.getElementById(id)?.checked === true);
}

function hasEnabledSmartDischargingAutomation() {
    return ['toggle-auto-export', 'toggle-weekly-discharge']
        .some(id => document.getElementById(id)?.checked === true);
}

function hasEnabledLocalAutomation() {
    return hasEnabledSmartChargingAutomation() || hasEnabledSmartDischargingAutomation() || Boolean(piOneOffPlan()) ||
        document.getElementById('toggle-rolling-schedule')?.checked === true;
}

function resetAutomationApplyButton(button) {
    if (!button) return;
    button.dataset.state = 'ready';
    button.textContent = button.dataset.defaultLabel || 'Apply Automations';
    button.style.opacity = '1';
    button.disabled = false;
}

// RUNS TO PUSH SCHEDULES VIA V3 API INSTEAD OF V0 LIVE-TOGGLE
async function evaluateLocalAutomations(btn = null, isStartup = false, oneOffOnly = false) {
    if (!globalFoxSN || !globalGasUrl) return;
    if (window.automationControl?.isPaused()) { if (btn) showToast('Resume automation before applying schedules.'); return false; }
    if (!btn && !canRunAutomaticActions()) return false;
    if (isCurrentlyUpdatingMode) {
        pendingAutomationEvaluation = true;
        return false;
    }
    if (automationResumePending && !automationDispatchAt) return false;
    const oneOff = piOneOffPlan();
    if (oneOffOnly && !oneOff) return false;
    if (oneOff) {
        if (!piOneOffDispatchAt || Date.now() - piOneOffDispatchAt > (3 * getEffectiveOctopusRefreshInterval() + 60) * 1000) return false;
        piOneOffAttemptAt = Date.now();
        piOneOffAttemptKey = oneOff.key;
    }
    
    if (btn) {
        btn.dataset.state = "busy";
        btn.textContent = "Syncing...";
        btn.style.opacity = "0.7";
        btn.disabled = true;
        
        // Wipe the Auto-Resume memory lock because the user manually clicked Apply
        window.fulfilledSchedule = null;
        console.log("Manual Apply: Auto-Resume memory cleared.");
    }

    const isAutoPrice = document.documentElement.querySelector('#toggle-auto-price')?.checked;
    const isAutoDispatch = document.documentElement.querySelector('#toggle-auto-dispatch')?.checked === true;
    const isAutoExport = document.documentElement.querySelector('#toggle-auto-export')?.checked;
    const rolling = document.getElementById('toggle-rolling-schedule')?.checked === true;
    const chargeCutoffMode = document.getElementById('charge-cutoff-mode')?.value === 'Standby' ? 'Standby' : 'Backup';
    const weeklyForce = getWeeklyForceConfig();
    const weeklyDischarge = getWeeklyDischargeConfig();
    const pauseDischargeDuringDispatch = document.getElementById('toggle-discharge-pause-dispatch')?.checked !== false;
    const disableForcedChargeDuringDischarge = document.getElementById('toggle-discharge-overrides-charge')?.checked !== false;
    // Freeze the exact worker snapshot used for this scheduler write. Octopus
    // may publish another revision while FoxESS is still confirming this one.
    const automationDispatches = (window.currentDispatches || []).map(dispatch => ({
        startDt: dispatch.startDt,
        endDt: dispatch.endDt
    }));

    if (weeklyForce.enabled && (!weeklyForce.startTime || !weeklyForce.endTime || weeklyForce.startTime === weeklyForce.endTime)) {
        showToast('Set different start and end times for the weekly forced-charge schedule.');
        resetAutomationApplyButton(btn);
        return false;
    }

    if (weeklyDischarge.enabled && (!weeklyDischarge.startTime || !weeklyDischarge.endTime || weeklyDischarge.startTime === weeklyDischarge.endTime)) {
        showToast('Set different start and end times for the weekly forced-discharge schedule.');
        resetAutomationApplyButton(btn);
        return false;
    }

    // Save configuration implicitly on run
    const automationConfig = {
        refreshIntervals: window.refreshPreferences?.values(),
        priceCheck: isAutoPrice,
        dispatchCheck: isAutoDispatch,
        exportCheck: isAutoExport,
        threshold: document.getElementById('price-threshold')?.value,
        exportThreshold: document.getElementById('export-threshold')?.value,
        pauseDischargeDuringDispatch,
        disableForcedChargeDuringDischarge,
        weeklyDischargeCheck: weeklyDischarge.enabled,
        weeklyDischargeStart: weeklyDischarge.startTime,
        weeklyDischargeEnd: weeklyDischarge.endTime,
        weeklyDischargeDays: weeklyDischarge.days,
        targetSoc: parseInt(document.getElementById('target-soc-limit')?.value || 80),
        applyLimit: document.getElementById('toggle-soc-limit')?.checked || false,
        rollingSchedule: rolling,
        chargeCutoffMode,
        autoResume: document.getElementById('toggle-auto-resume')?.checked || false,
        dispatchSocLimit: parseInt(document.getElementById('dispatch-soc-limit')?.value || 80),
        applyDispatchLimit: document.getElementById('toggle-dispatch-soc-limit')?.checked || false,
        weeklyForceCheck: weeklyForce.enabled,
        weeklyForceStart: weeklyForce.startTime,
        weeklyForceEnd: weeklyForce.endTime,
        weeklyForceDays: weeklyForce.days,
        minSoc: Math.max(11, parseInt(document.getElementById('adv-min-soc')?.value || 11)),
        fdPwr: parseInt(document.getElementById('adv-fd-pwr')?.value || 5000)
    };
    localStorage.setItem('foxAutomations', JSON.stringify(automationConfig));
    if (window.linuxRuntime && window.linuxRole !== 'worker') {
        await updateLinuxState({ automations: automationConfig });
        resetAutomationApplyButton(btn);
        return true;
    }
    if (rolling && isAutoDispatch && (!automationDispatchAt ||
        Date.now() - automationDispatchAt > (3 * getEffectiveOctopusRefreshInterval() + 60) * 1000)) {
        nextRollingScheduleAt = Date.now() + 60_000;
        resetAutomationApplyButton(btn);
        return false;
    }
    if (chargeCutoffMode === 'Backup' && window.foxCutoffBackupSupported === undefined &&
        document.getElementById('charge-cutoff-mode')?.value === 'Backup') {
        isCurrentlyUpdatingMode = true;
        try { await fetchFoxSchedules({ refreshMode: false }); }
        finally { isCurrentlyUpdatingMode = false; }
        if (pendingAutomationEvaluation) {
            pendingAutomationEvaluation = false;
            return evaluateLocalAutomations(btn, isStartup, oneOffOnly);
        }
    }
    const cutoffBackup = chargeCutoffMode === 'Backup' && window.foxCutoffBackupSupported === true;
    
    // Toggle borders when user clicks apply
    const blockUnified = document.getElementById('block-unified-auto');
    if (blockUnified) blockUnified.classList.toggle('block-countdown-octo', hasEnabledSmartChargingAutomation());
    document.getElementById('block-discharge-auto')?.classList.toggle('block-countdown-fox', hasEnabledSmartDischargingAutomation());
    
    const now = new Date();
    
    // Apply Scheduler-V3 Hardware Limits early to embed them during timeline generation
    const applyLimit = document.getElementById('toggle-soc-limit')?.checked;
    const targetSoc = parseInt(document.getElementById('target-soc-limit')?.value || 80);
    const applyDispatchLimit = document.getElementById('toggle-dispatch-soc-limit')?.checked;
    const dispatchSocLimit = parseInt(document.getElementById('dispatch-soc-limit')?.value || 80);
    const minSoc = Math.max(11, parseInt(document.getElementById('adv-min-soc')?.value || 11));
    const fdPwr = parseInt(document.getElementById('adv-fd-pwr')?.value || 5000);

    if (window.fulfilledSchedule && (now.getTime() >= window.fulfilledSchedule.until || cutoffBackup)) {
        window.fulfilledSchedule = null;
    }
    const timelineOptions = {
        isAutoPrice, isAutoDispatch, isAutoExport, cutoffBackup, weeklyForce, weeklyDischarge, oneOff,
        automationDispatches, pauseDischargeDuringDispatch, disableForcedChargeDuringDischarge,
        applyLimit, targetSoc, applyDispatchLimit, dispatchSocLimit, minSoc
    };
    const timeline = buildAutomationTimeline(now, timelineOptions, rolling);
    // Reconstruct continuous groups. FoxESS merges adjacent periods when mode
    // and SOC match, even if the app's internal source label is different.
    const todayGroups = buildScheduleGroupsFromTimeline(timeline, minSoc, fdPwr, cutoffBackup);
    let rollingPlan = null;
    if (rolling) {
        const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        const tomorrowGroups = buildScheduleGroupsFromTimeline(
            buildAutomationTimeline(tomorrow, timelineOptions, true), minSoc, fdPwr, cutoffBackup
        );
        rollingPlan = selectRollingSchedule(todayGroups, tomorrowGroups, now);
    }
    const groups = rollingPlan?.groups ?? prioritizeAutomationGroups(todayGroups, now);
    nextRollingScheduleAt = rollingPlan?.boundary ?? Infinity;
    const dayPlan = rollingPlan && {
        endsAt: rollingPlan.endsAt, rows: rollingPlan.rows,
        backupUnavailable: chargeCutoffMode === 'Backup' && !cutoffBackup
    };
    renderRollingDayPlan(dayPlan);
    const expected = scheduleFingerprint(prepareFoxSchedulePayload(groups).activeGroups);
    const showConfirmation = async resultGroups => {
        if (dayPlan) {
            confirmedRollingFingerprint = expected;
            for (const row of dayPlan.rows) if (row.state === 'pending') row.state = 'confirmed';
            renderRollingDayPlan(dayPlan);
        } else {
            confirmedRollingFingerprint = null;
        }
        if (window.linuxRuntime && window.linuxRole === 'worker') {
            const status = dayPlan && rollingPlan.queued ? 'partial' : isAutoDispatch ? 'confirmed' : 'disabled';
            await publishLinuxDispatchSnapshot(automationDispatches, status, {
                scheduleFingerprint: scheduleFingerprint(resultGroups), dayPlan
            });
        }
    };

    // Keep source information locally because FoxESS strips unknown metadata and
    // may merge adjacent periods with identical mode/SOC values.
    window.lastAutomationGroups = groups.map(group => ({ ...group, extraParam: { ...group.extraParam } }));

    try {
        const canReuse = groups.length <= 5 && (!oneOff || (isStartup && oneOff.key === piOneOffConfirmedKey));
        const lastRead = Number(window.lastFoxScheduleReadAt) || 0;
        const recentRead = lastRead > 0 && Date.now() - lastRead <= Math.max(600, foxRefreshInterval) * 1000;
        const cachedMatch = canReuse && Array.isArray(window.activeFoxGroups)
            && foxSchedulesBehaveEquivalent(window.activeFoxGroups, groups);
        const needsFreshRead = automationResumePending || (canReuse && (!recentRead
            || (cachedMatch && rollingPlan && confirmedRollingFingerprint !== expected)));
        let current = window.activeFoxGroups;
        if (needsFreshRead) {
            let queued;
            isCurrentlyUpdatingMode = true;
            try {
                current = await fetchFoxSchedules({ refreshMode: false, freshSchedule: true });
            } finally {
                queued = finishFoxScheduleUpdate();
            }
            if (queued || (automationResumePending && !automationDispatchAt)) {
                resetAutomationApplyButton(btn);
                return false;
            }
            automationResumePending = false;
            foxWriteNeedsReadback = false;
        }
        if (window.automationControl?.isPaused()) {
            resetAutomationApplyButton(btn);
            return false;
        }
        const equivalent = canReuse && !foxWriteNeedsReadback && Array.isArray(current)
            && foxSchedulesBehaveEquivalent(current, groups);
        const result = equivalent ? { groups, droppedCount: 0 } : await pushGroupsToFoxESS(groups, 3, oneOff, rollingPlan?.boundary);
        if (oneOff && !equivalent) {
            if (!oneOff.active.length) {
                piOneOffState = await requestPiOneOffCharge({ action: 'settled', revision: oneOff.revision }, true);
            } else {
                piOneOffState = await requestPiOneOffCharge(undefined, true);
                if (piOneOffPlan()?.key !== oneOff.key) throw new Error('The one-off window changed. Reconciliation queued.');
            }
            if (!result.droppedCount) piOneOffConfirmedKey = oneOff.key;
        }
        if (result.droppedCount > 0) throw new Error('FoxESS applied only five periods. Reduce automation periods; the full schedule is not confirmed.');
        await showConfirmation(result.groups);
    } catch (error) {
        confirmedRollingFingerprint = null;
        if (window.linuxRuntime && window.linuxRole === 'worker' && (isAutoDispatch || dayPlan)) {
            try {
                await publishLinuxDispatchSnapshot(automationDispatches, 'failed', { error: error.message, dayPlan });
            } catch (publishError) {
                console.warn('Unable to publish the failed Smart Dispatch state.', publishError);
            }
        }
        if (error.rateLimited === true) {
            // Hold the ordinary FoxESS cycle until the shared cooldown ends.
            window.nextFoxTime = Math.max(Number(window.nextFoxTime) || 0,
                Number(window.foxRateLimitedUntil) || Date.now() + FOX_RATE_LIMIT_BACKOFF_MS);
            const resumeAt = new Date(Number(window.foxRateLimitedUntil) || Date.now()).toLocaleTimeString();
            showToast(`FoxESS rate limit reached. The next schedule write waits until ${resumeAt}.`);
        } else {
            showToast(`Automation schedules were not applied: ${error.message}`);
        }
        if (btn) {
            btn.dataset.state = 'failed';
            btn.textContent = '❌ Apply Failed';
            btn.style.background = '#ef4444';
            btn.style.opacity = '1';
            btn.disabled = false;
        }
        return false;
    }
    
    // Provide brief success feedback on the buttons
    ['btn-save-unified', 'btn-save-discharge'].forEach(id => {
        const applyButton = document.getElementById(id);
        if (!applyButton) return;
        applyButton.dataset.state = 'success';
        applyButton.textContent = '✅ Applied Automations';
        setTimeout(() => {
            resetAutomationApplyButton(applyButton);
            applyButton.style.background = '#94a3b8';
        }, 2500);
    });
    
    // Fetch current work mode 1 minute (60000ms) after applying new schedules (bypass cache)
    setTimeout(() => fetchCurrentWorkMode(true), 60000);
    return true;
}

// ==========================================
// MANUAL SCHEDULER (V3)
// ==========================================
async function setV3Schedule(mode) {
    const errorDiv = document.getElementById('fox-error');
    const successDiv = document.getElementById('fox-success');
    errorDiv.style.display = 'none'; successDiv.style.display = 'none';

    if (!globalGasUrl || !globalFoxSN) { 
        errorDiv.textContent = "Load dashboard with Fox credentials first."; 
        errorDiv.style.display = 'block'; 
        return; 
    }
    
    const startVal = document.getElementById('v3-start').value.split(':');
    const endVal = document.getElementById('v3-end').value.split(':');
    
    if(startVal.length !== 2 || endVal.length !== 2) {
        errorDiv.textContent = "Select valid start and end times."; errorDiv.style.display = 'block'; return;
    }

    const path = '/op/v3/device/scheduler/enable';
    try {
        const payload = {
            url: `https://www.foxesscloud.com${path}`,
            headers: getFoxHeaders(path),
            body: {
                deviceSN: globalFoxSN, isDefault: false,
                groups: [{
                    startHour: parseInt(startVal[0], 10), startMinute: parseInt(startVal[1], 10),
                    endHour: parseInt(endVal[0], 10), endMinute: parseInt(endVal[1], 10),
                    workMode: mode
                }]
            }
        };
        incrementFoxApi();
        const data = await fetchJson(globalGasUrl, { method: 'POST', body: JSON.stringify(payload) });
        
        if (data.errno !== 0) throw new Error(data.msg || `API Error: ${data.errno}`);
        
        const refreshedGroups = await fetchFoxSchedules({
            expectedGroups: payload.body.groups,
            attempts: 4,
            manual: true
        }); // Wait for FoxESS propagation before redrawing the list
        if (scheduleFingerprint(refreshedGroups, true) !== scheduleFingerprint(payload.body.groups, true)) {
            throw new Error('FoxESS did not confirm the manual schedule');
        }
        successDiv.innerHTML = `✅ <strong>Success!</strong> Forced ${escapeHtml(mode)} from ${escapeHtml(document.getElementById('v3-start').value)} to ${escapeHtml(document.getElementById('v3-end').value)}`;
        successDiv.style.display = 'block';
        setTimeout(() => fetchCurrentWorkMode(true), 3000); // Verify device mode via API after 3 seconds
    } catch (err) {
        errorDiv.textContent = `Scheduler Failed: ${err.message}`; errorDiv.style.display = 'block';
    }
}

// Tariff Chart Builders
function drawPriceCharts(peak, offPeak, dispatches, importRates = window.importRates || [], exportRates = window.exportRates || []) {
    const chartState = JSON.stringify({
        day: new Date().toDateString(),
        currency: window.priceDisplay?.read(),
        pending: Boolean(octopusTariffPromise),
        problem: octopusTariffProblem,
        peak,
        offPeak,
        dispatches,
        importRates: importRates,
        exportRates: exportRates
    });
    const chartsAlreadyRendered = importPriceChartInst
        && (!exportRates.length || exportPriceChartInst);
    if (window.lastChartState === chartState && chartsAlreadyRendered) return;
    window.lastChartState = chartState;
    
    if (importPriceChartInst) importPriceChartInst.destroy();
    if (exportPriceChartInst) exportPriceChartInst.destroy();
    importPriceChartInst = null;
    exportPriceChartInst = null;

    const labels = [];
    const importDataPoints = [];
    const exportDataPoints = [];
    const now = new Date();
    
    for (let h = 0; h <= 24; h++) {
        for (let m = 0; m < 60; m += 30) {
            if (h === 24 && m > 0) break;
            labels.push(h === 24 ? '24:00' : `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`);
            
            const slotDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0);
            const slotTime = slotDate.getTime();
            
            // Import prices are the default series and drive target-price charging.
            const importRate = getRateAtTime(importRates, slotTime);
            let importSlotPrice = importRate ? parseFloat(importRate.value_inc_vat.toFixed(2)) : null;

            // Export prices remain separate so SEG never replaces import pricing.
            const exportRate = getRateAtTime(exportRates, slotTime);
            const exportSlotPrice = exportRate
                ? parseFloat(exportRate.value_inc_vat.toFixed(2))
                : null;
            
            // Smart dispatch affects the import cost only, never the SEG rate.
            const slotEnd = slotTime + 30 * 60 * 1000; // Slot duration is 30 mins
            
            if (importSlotPrice !== null && Number.isFinite(offPeak) && dispatches && dispatches.some(d => {
                const start = new Date(d.startDt).getTime();
                const end = new Date(d.endDt).getTime();
                return (start < slotEnd && end > slotTime); // True overlap condition
            })) {
                importSlotPrice = offPeak;
            }
            
            importDataPoints.push(window.priceDisplay ? window.priceDisplay.convert(importSlotPrice) : importSlotPrice);
            exportDataPoints.push(window.priceDisplay ? window.priceDisplay.convert(exportSlotPrice) : exportSlotPrice);
        }
    }

    // Generate dynamic chart colors based on current theme
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const gridColor = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const buildChartOptions = accentColor => ({
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: 'index' },
        plugins: {
            legend: { display: false },
            tooltip: {
                displayColors: false,
                callbacks: {
                    title: items => items[0]?.label || '',
                    label: context => `${context.parsed.y.toFixed(window.priceDisplay?.read().enabled ? 4 : 2)} ${window.priceDisplay?.unit() || 'p/kWh'}`
                }
            }
        },
        scales: {
            x: {
                ticks: { maxTicksLimit: 7, color: textColor },
                grid: { display: false }
            },
            y: {
                beginAtZero: true,
                border: { display: false },
                title: { display: true, text: window.priceDisplay?.unit() || 'p/kWh', color: textColor },
                ticks: { color: textColor, maxTicksLimit: 5 },
                grid: { color: gridColor }
            }
        },
        elements: {
            line: { borderColor: accentColor }
        }
    });

    const importCanvas = document.getElementById('importPriceChart');
    const importEmpty = document.getElementById('import-chart-empty');
    const hasImportChartData = importDataPoints.some(value => value !== null);
    importCanvas.style.display = hasImportChartData ? 'block' : 'none';
    importEmpty.style.display = hasImportChartData ? 'none' : 'grid';
    importEmpty.textContent = octopusTariffPromise ? 'Loading import tariff…' : octopusTariffProblem ? 'Import tariff unavailable. Automatic retry continues.' : 'No import tariff data available.';

    if (hasImportChartData) {
        importPriceChartInst = new Chart(importCanvas.getContext('2d'), {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Import tariff',
                    data: importDataPoints,
                    borderColor: '#10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.14)',
                    stepped: 'after',
                    fill: true,
                    borderWidth: 2.5,
                    pointRadius: 0,
                    spanGaps: false
                }]
            },
            options: buildChartOptions('#10b981')
        });
    }

    const exportCanvas = document.getElementById('exportPriceChart');
    const exportEmpty = document.getElementById('export-chart-empty');
    const hasExportChartData = exportDataPoints.some(value => value !== null);
    exportCanvas.style.display = hasExportChartData ? 'block' : 'none';
    exportEmpty.style.display = hasExportChartData ? 'none' : 'grid';
    exportEmpty.textContent = octopusTariffPromise ? 'Loading export tariff…' : octopusTariffProblem ? 'Export tariff unavailable. Automatic retry continues.' : 'No active export tariff rate available.';

    if (hasExportChartData) {
        exportPriceChartInst = new Chart(exportCanvas.getContext('2d'), {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Export tariff',
                    data: exportDataPoints,
                    borderColor: '#3b82f6',
                    backgroundColor: 'rgba(59, 130, 246, 0.14)',
                    stepped: 'after',
                    fill: true,
                    borderWidth: 2.5,
                    pointRadius: 0,
                    spanGaps: false
                }]
            },
            options: buildChartOptions('#3b82f6')
        });
    }
}

function previewScheduleTimes() {
    const isEnabled = document.getElementById('toggle-auto-price').checked;
    const threshold = parseFloat(document.getElementById('price-threshold').value || 0);
    const display = document.getElementById('price-target-times');
    
    if (!isEnabled) { display.innerHTML = ''; return; }
    if (!window.importRates?.length) { display.innerHTML = 'Waiting for import rate data...'; return; }

    const now = new Date();
    let blocks = [];
    let current = null;

    getTariffSlotsForDate(window.importRates, now)
        .sort((a,b) => new Date(a.valid_from) - new Date(b.valid_from))
        .forEach(r => {
            if (r.value_inc_vat <= threshold) {
                if (!current) current = { start: new Date(r.valid_from), end: new Date(r.valid_to) };
                else if (current.end.getTime() === new Date(r.valid_from).getTime()) current.end = new Date(r.valid_to);
                else { blocks.push(current); current = { start: new Date(r.valid_from), end: new Date(r.valid_to) }; }
            }
        });
    if (current) blocks.push(current);

    blocks = blocks.filter(b => b.end > now).slice(0, 3); 
    if (blocks.length === 0) display.innerHTML = `No upcoming drops &le; ${threshold}p.`;
    else display.innerHTML = blocks.map(b => `🕒 ${b.start.toLocaleString([], {month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'})} - ${b.end.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}`).join('<br>');
}

function previewDischargeTimes() {
    const display = document.getElementById('export-target-times');
    if (!display) return;
    const isEnabled = document.getElementById('toggle-auto-export')?.checked === true;
    const threshold = parseFloat(document.getElementById('export-threshold')?.value || 0);

    if (!isEnabled) { display.innerHTML = ''; return; }
    if (!window.exportRates?.length) { display.innerHTML = 'Waiting for SEG export rate data...'; return; }

    const now = new Date();
    let blocks = [];
    let current = null;

    getTariffSlotsForDate(window.exportRates, now)
        .sort((a, b) => new Date(a.valid_from) - new Date(b.valid_from))
        .forEach(rate => {
            if (rate.value_inc_vat >= threshold) {
                if (!current) current = { start: new Date(rate.valid_from), end: new Date(rate.valid_to) };
                else if (current.end.getTime() === new Date(rate.valid_from).getTime()) current.end = new Date(rate.valid_to);
                else {
                    blocks.push(current);
                    current = { start: new Date(rate.valid_from), end: new Date(rate.valid_to) };
                }
            }
        });
    if (current) blocks.push(current);

    blocks = blocks.filter(block => block.end > now).slice(0, 3);
    display.innerHTML = blocks.length === 0
        ? `No upcoming SEG export periods &ge; ${threshold}p.`
        : blocks.map(block => `🕒 ${block.start.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} - ${block.end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`).join('<br>');
}

function showError(msg, service = '') {
    const errorDiv = document.getElementById('error');
    errorDiv.dataset.service = service;
    errorDiv.textContent = 'Error: ' + msg;
    errorDiv.style.display = 'block';
}

function toggleFullScreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.warn(`Error attempting to enable fullscreen: ${err.message}`);
        });
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    }
}

function toggleScreenSaver() {
    const overlay = document.getElementById('screen-saver-overlay');
    overlay.style.display = (overlay.style.display === 'none') ? 'block' : 'none';
}

// A resume uses fresh dispatches and REST schedule data before reconciliation.
window.addEventListener('automation-resumed', () => {
    lastDispatchesStr = null;
    window.fulfilledSchedule = null;
    piOneOffDispatchAt = 0;
    automationDispatchAt = 0;
    confirmedRollingFingerprint = null;
    piOneOffConfirmedKey = null;
    if ((!window.linuxRuntime || window.linuxRole === 'worker') && globalFoxSN && globalGasUrl) {
        automationResumePending = true;
        automationResumeRevision++;
        window.lastFoxScheduleReadAt = 0;
        void (async () => {
            await dashboardRefreshPromise;
            await initDashboard(true);
        })()
            .catch(error => console.warn('Automation resume refresh failed; the next normal check will retry.', error));
    }
});

// Manual data refresh follows the same transport as the active edition.
let overviewRefreshPromise = null;
function getOverviewRefreshStatus() {
    const remoteWorker = window.linuxRuntime && window.linuxRole !== 'worker' ? window.integrationMonitor?.snapshot().remote?.worker : null;
    const fresh = remoteWorker && Date.now() - remoteWorker.updatedAt < 15000;
    return { octopusNextAt: fresh ? remoteWorker.octopusNextAt : window.nextOctoTime || null,
        foxessNextAt: fresh ? remoteWorker.foxessNextAt : window.nextFoxTime || null,
        foxessScheduleNextAt: window.nextFoxTime || null,
        workerTiming: Boolean(fresh),
        workerBusy: fresh ? {octopus:remoteWorker.octopusBusy,foxess:remoteWorker.foxessBusy} : {},
        running: overviewRefreshPromise !== null };
}
function refreshOverviewNow() {
    if (overviewRefreshPromise) return overviewRefreshPromise;
    const now = Date.now();
    window.nextOctoTime = now + getEffectiveOctopusRefreshInterval() * 1000;
    window.nextFoxTime = now + foxRefreshInterval * 1000;
    overviewRefreshPromise = (async () => {
        if (window.linuxRuntime && window.linuxRole !== 'worker') {
            try {
                await fetchJson('/api/integration-status', {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'refresh'})});
                window.integrationMonitor?.success('octopus', 'worker-refresh');
                window.integrationMonitor?.success('foxess', 'worker-refresh');
            } catch (error) {
                for (const service of ['octopus', 'foxess']) window.integrationMonitor?.failure(service, 'worker-refresh', error);
            }
        }
        const jobs = [initDashboard(true, 0)];
        if (globalFoxSN && globalGasUrl) {
            jobs.push(fetchFoxSchedules({ refreshMode: false }), fetchCurrentWorkMode(false));
            if (window.linuxRuntime) jobs.push(fetchLinuxLiveTelemetry(true));
        }
        await Promise.allSettled(jobs);
        await window.integrationMonitor?.pollPi();
    })().finally(() => { overviewRefreshPromise = null; });
    return overviewRefreshPromise;
}

function requestWorkerDataRefresh() {
    if (!window.linuxRuntime || window.linuxRole !== 'worker') return;
    window.nextOctoTime = Date.now();
    window.nextFoxTime = Date.now();
}
