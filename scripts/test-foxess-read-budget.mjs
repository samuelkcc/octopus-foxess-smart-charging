// Copyright (C) 2026 SCKC. GPL-3.0-or-later.
// Shared engine check: one device-mode read carries telemetry and stays inside the budget.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
let now = Date.parse('2026-10-27T10:00:00Z');
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}
const fields = new Map();
const field = id => {
  if (!fields.has(id)) fields.set(id, { checked: false, value: '', textContent: '', style: {}, className: '', classList: { toggle() {}, add() {}, remove() {} }, dataset: {} });
  return fields.get(id);
};
const calls = { mode: 0, telemetry: 0 };
const context = vm.createContext({
  console: { log() {}, warn() {} }, Date: Clock, calls,
  window: { addEventListener() {}, location: { href: 'https://test.invalid/' } },
  document: { addEventListener() {}, getElementById: field, querySelectorAll: () => [], documentElement: { querySelector: selector => field(selector.slice(1)) } },
  localStorage: { getItem: () => null, setItem() {} },
  sessionStorage: { getItem: () => null },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {}
});
vm.runInContext(source, context);
vm.runInContext(`
globalFoxSN = 'dummy-device';
globalGasUrl = 'https://relay.invalid/';
getFoxHeaders = () => ({});
incrementFoxApi = () => {};
updateModeBadge = () => {};
renderProtectionOverview = () => {};
window.integrationMonitor = null;
fetchJson = async (_url, options) => {
  const payload = JSON.parse(options.body);
  if (payload.url.endsWith('/op/v0/device/setting/get')) { calls.mode++; return { errno: 0, result: { value: 'SelfUse' } }; }
  calls.telemetry++;
  return { errno: 0, _fetchedAt: Date.now(), result: [{ datas: [{ variable: 'SoC', value: 55 }] }] };
};
`, context);
const fetchMode = force => vm.runInContext(`fetchCurrentWorkMode(${force})`, context);

// Browser edition: one forced pair runs, then repeats stay inside the forced floor.
await fetchMode(true);
assert.deepEqual([calls.mode, calls.telemetry], [1, 1], 'A forced read takes one mode call and one telemetry call');
now += 100_000;
await fetchMode(true);
assert.deepEqual([calls.mode, calls.telemetry], [1, 1], 'A forced read inside two minutes spends nothing');
now += 500_000;
await fetchMode(false);
assert.deepEqual([calls.mode, calls.telemetry], [2, 2], 'The pair refreshes at the ten minute floor');
now += 30_000;
await fetchMode(false);
assert.deepEqual([calls.mode, calls.telemetry], [2, 2], 'A periodic refresh reuses the cached pair');

// Pi edition: the worker publishes telemetry, so the browser needs only the mode read.
now += 700_000;
vm.runInContext(`
window.linuxRuntime = true;
window.lastFoxTelemetry = { SoC: 61, pvPower: 2.4 };
window.lastFoxTelemetryUpdate = new Date(Date.now() - 10000).toISOString();
window.lastModeFetchTime = 0; window.cachedModeValue = undefined;
`, context);
await fetchMode(true);
assert.deepEqual([calls.mode, calls.telemetry], [3, 2], 'Fresh published telemetry needs no REST telemetry call');
assert.equal(vm.runInContext('window.lastFoxTelemetry.SoC', context), 61, 'The published sample stays available for the badge');

console.log('Device-mode and telemetry reads share one budget: forced reads stay two minutes apart, periodic reads follow the saved interval, and Pi telemetry is reused.');
