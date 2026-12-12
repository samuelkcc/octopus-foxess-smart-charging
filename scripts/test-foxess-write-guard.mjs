// Copyright (C) 2026 SCKC. GPL-3.0-or-later.
// Shared engine checks: schedule reuse, command retry spacing, and errno 40404 handling.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const start = new Date(2026, 9, 27, 1, 0);
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [start.getTime()])); }
  static now() { return start.getTime(); }
}
const plain = value => JSON.parse(JSON.stringify(value));
const fields = new Map();
const field = id => {
  if (!fields.has(id)) fields.set(id, { checked: false, value: '', style: {}, classList: { toggle() {} }, dataset: {} });
  return fields.get(id);
};
const store = new Map();
const waits = [];
const listeners = new Map();
const context = vm.createContext({
  console: { log() {}, warn() {} }, Date: Clock,
  window: { addEventListener: (name, fn) => listeners.set(name, fn), location: { href: 'https://test.invalid/' } },
  document: { addEventListener() {}, getElementById: field, querySelectorAll: () => [], documentElement: { querySelector: selector => field(selector.slice(1)) } },
  localStorage: { getItem: key => store.get(key) || null, setItem: (key, value) => store.set(key, value) },
  sessionStorage: { getItem: () => null },
  // Record every retry pause and let it finish at once.
  setTimeout: (task, milliseconds) => { waits.push(milliseconds); task?.(); return 1; },
  clearTimeout() {}, setInterval: () => 1, clearInterval() {}
});
vm.runInContext(source, context);
vm.runInContext(`
window.linuxRuntime = true;
window.linuxRole = 'worker';
globalFoxSN = 'dummy-device';
globalGasUrl = '/api/foxess';
canRunAutomaticActions = () => true;
showToast = message => { globalThis.lastToast = message; };
getFoxHeaders = () => ({});
incrementFoxApi = () => {};
publishLinuxDispatchSnapshot = async () => {};
fetchCurrentWorkMode = async () => {};
getWeeklyForceConfig = () => ({ enabled: true, startTime: '23:30', endTime: '05:30', days: [0,1,2,3,4,5,6] });
getWeeklyDischargeConfig = () => ({ enabled: false, startTime: '', endTime: '', days: [] });
window.currentDispatches = [{ startDt: new Date(2026,9,27,0,30).toISOString(), endDt: new Date(2026,9,27,2,0).toISOString() }];
globalThis.testGroups = [{ startHour: 0, startMinute: 0, endHour: 5, endMinute: 30, workMode: 'ForceCharge', extraParam: { fdSoc: 100, fdPwr: 5000 } }];
globalThis.realPush = pushGroupsToFoxESS;
globalThis.realRead = fetchFoxSchedules;
globalThis.pushes = [];
globalThis.reads = 0;
globalThis.writes = 0;
`, context);
field('toggle-auto-dispatch').checked = true;
field('toggle-discharge-pause-dispatch').checked = true;
field('toggle-discharge-overrides-charge').checked = true;

// Command retries wait tens of seconds, and a rate limit ends them at once.
const period = { startHour: 0, startMinute: 0, endHour: 5, endMinute: 30, workMode: 'ForceCharge', extraParam: { fdSoc: 100, fdPwr: 5000 } };
vm.runInContext(`
fetchJson = async () => ({ errno: 123, msg: 'FoxESS rejected the command' });
`, context);
await assert.rejects(vm.runInContext('realPush(testGroups, 3)', context), /rejected the command/);
assert.deepEqual(waits, [30_000, 60_000], 'Command retries pause 30 s then 60 s, not 2 s and 4 s');

waits.length = 0;
vm.runInContext(`
writes = 0;
fetchJson = async () => { writes++; throw Object.assign(new Error('Too many attempts. Please try again later.'), { rateLimited: true }); };
`, context);
await assert.rejects(vm.runInContext('realPush(testGroups, 3)', context), /Too many attempts/);
assert.equal(vm.runInContext('writes', context), 1, 'errno 40404 must not start another command attempt');
assert.deepEqual(waits, [], 'A rate limit adds no retry pause');

vm.runInContext('window.foxRateLimitedUntil = Date.now() + 60000; writes = 0;', context);
await assert.rejects(vm.runInContext('realPush(testGroups, 3)', context), /waits for the cooldown/);
assert.equal(vm.runInContext('writes', context), 0, 'The shared cooldown blocks the next command before transport');
vm.runInContext('window.foxRateLimitedUntil = 0; foxWriteNeedsReadback = false;', context);

vm.runInContext(`
globalThis.attempts = [];
fetchJson = async () => { attempts.push('write'); throw new Error('No readable response'); };
fetchFoxSchedules = async ({freshSchedule}) => {
  attempts.push(freshSchedule ? 'fresh read' : 'cached read');
  return testGroups;
};
`, context);
await vm.runInContext('realPush(testGroups, 3)', context);
assert.deepEqual(plain(context.attempts), ['write', 'fresh read'], 'A matching official readback prevents a second write');

vm.runInContext(`
attempts = [];
fetchFoxSchedules = async () => { attempts.push('read'); throw new Error('Readback unavailable'); };
`, context);
await assert.rejects(vm.runInContext('realPush(testGroups, 3)', context), /Readback unavailable/);
assert.deepEqual(plain(context.attempts), ['write', 'read', 'read'], 'An unreadable schedule prevents a retry');
vm.runInContext('foxWriteNeedsReadback = false;', context);

// Reuse rules: same settings and same covered minutes need no command.
const stored = vm.runInContext(`[
  { startHour: 0, startMinute: 0, endHour: 0, endMinute: 30, workMode: 'ForceCharge', fdSoc: 100, fdPwr: 5000, enable: 1 },
  { startHour: 0, startMinute: 30, endHour: 5, endMinute: 30, workMode: 'ForceCharge', fdSoc: 100, fdPwr: 5000, enable: 1 }
]`, context);
assert.equal(vm.runInContext('foxSchedulesBehaveEquivalent', context)(stored, plain([period])), true,
  'Adjacent stored periods at the same settings cover the requested period');
assert.equal(vm.runInContext('foxSchedulesBehaveEquivalent', context)(
  [{ startHour: 23, startMinute: 30, endHour: 5, endMinute: 30, workMode: 'ForceCharge', fdSoc: 100, fdPwr: 5000, enable: 1 }],
  plain([period])
), false, 'An overnight stored period is not equal to a midnight plan');
assert.equal(vm.runInContext('foxSchedulesBehaveEquivalent', context)(stored,
  [{ ...period, extraParam: { fdSoc: 80 } }]
), false, 'A lower dispatch SOC must rewrite the period');
assert.equal(vm.runInContext('foxSchedulesBehaveEquivalent', context)(
  [...stored, { startHour: 12, startMinute: 0, endHour: 14, endMinute: 0, workMode: 'ForceCharge', fdSoc: 100, fdPwr: 5000, enable: 1 }],
  plain([period])
), false, 'A stored period outside the plan must still be removed');
assert.equal(vm.runInContext('foxSchedulesBehaveEquivalent', context)(
  [...stored, { startHour: 0, startMinute: 0, endHour: 0, endMinute: 0, workMode: 'SelfUse', enable: 0 }],
  plain([period])
), true, 'Disabled padding is not an active period');

// A plan the stored periods already apply must not spend a call.
vm.runInContext(`
pushGroupsToFoxESS = async groups => { pushes.push(groups); return { groups, droppedCount: 0 }; };
fetchFoxSchedules = async () => { reads++; return window.activeFoxGroups; };
window.activeFoxGroups = [];
pushes = []; reads = 0;
`, context);
await vm.runInContext('evaluateLocalAutomations(null, true)', context);
const planned = plain(vm.runInContext('pushes[0]', context));
assert.ok(planned?.length, 'The first plan writes the schedule');

const split = [
  { ...planned[0], endHour: 0, endMinute: 30 },
  { ...planned[0], startHour: 0, startMinute: 30 },
  ...planned.slice(1)
];
context.__split = split;
vm.runInContext('window.activeFoxGroups = __split; window.lastFoxScheduleReadAt = Date.now(); pushes = []; reads = 0;', context);
await vm.runInContext('evaluateLocalAutomations(null, true)', context);
assert.equal(vm.runInContext('pushes.length', context), 0, 'A covered plan must not write a schedule');
assert.equal(vm.runInContext('reads', context), 0, 'A covered plan must not add a read');

// A stored period at another SOC cannot cover the plan, so the write stays.
vm.runInContext('window.activeFoxGroups = __split.map(g => ({ ...g, extraParam: { ...g.extraParam, fdSoc: 80 } })); pushes = []; reads = 0;', context);
await vm.runInContext('evaluateLocalAutomations(null, true)', context);
assert.equal(vm.runInContext('pushes.length', context), 1, 'Different settings must rewrite the schedule');

vm.runInContext('window.activeFoxGroups = __split; pushes = []; reads = 0;', context);
field('adv-min-soc').value = '40';
await vm.runInContext('evaluateLocalAutomations(null, true)', context);
assert.equal(vm.runInContext('pushes.length', context), 1, 'A change to the minimum grid SOC must rewrite the schedule');
field('adv-min-soc').value = '';

vm.runInContext(`
globalThis.publications = [];
publishLinuxDispatchSnapshot = async (_dispatches, status) => publications.push(status);
window.lastFoxScheduleReadAt = 0;
fetchFoxSchedules = realRead;
fetchJson = async () => { throw Object.assign(new Error('Rate limit reached'), {rateLimited:true}); };
pushes = [];
`, context);
assert.equal(await vm.runInContext('evaluateLocalAutomations(null, false)', context), false);
assert.deepEqual(plain(context.publications), ['failed'], 'A failed official read cannot confirm an expired matching cache');
assert.equal(context.pushes.length, 0);

vm.runInContext(`
window.linuxRuntime = false;
window.lastFoxScheduleReadAt = Date.now();
`, context);
const button = field('btn-save-unified');
assert.equal(await vm.runInContext("evaluateLocalAutomations(document.getElementById('btn-save-unified'))", context), true);
assert.equal(button.disabled, false, 'Apply is usable again when the existing schedule already matches');
assert.equal(context.pushes.length, 0);

vm.runInContext(`
initDashboard = async () => {};
fetchFoxSchedules = async ({freshSchedule}) => {
  attempts.push(freshSchedule ? 'fresh read' : 'cached read');
  return __split;
};
attempts = [];
`, context);
listeners.get('automation-resumed')();
assert.equal(await vm.runInContext('evaluateLocalAutomations(null, false)', context), false, 'Resume waits for valid dispatches');
assert.deepEqual(plain(context.attempts), []);
vm.runInContext('automationDispatchAt = Date.now();', context);
assert.equal(await vm.runInContext('evaluateLocalAutomations(null, false)', context), true);
assert.deepEqual(plain(context.attempts), ['fresh read'], 'Resume must bypass the scheduler cache');

console.log('FoxESS schedule reuse, fresh resume, failed-read handling, SOC comparison, Apply recovery, and guarded write retries passed.');
