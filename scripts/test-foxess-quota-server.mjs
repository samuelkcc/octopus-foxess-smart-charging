// Copyright (C) 2026 SCKC. GPL-3.0-or-later.
// Pi service behaviour against a mocked FoxESS Cloud. Live hardware is not a test host.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';

const root = await mkdtemp(path.join(os.tmpdir(), 'foxess-quota-'));
const port = 30000 + Math.floor(Math.random() * 15000);
const origin = `http://127.0.0.1:${port}`;
const toggle = path.join(root, 'upstream-mode');
const offsetFile = path.join(root, 'clock-offset');
const callsFile = path.join(root, 'upstream-calls.txt');
const hook = path.join(root, 'mock-fetch.mjs');
await writeFile(toggle, 'ok');
await writeFile(offsetFile, '0');
await writeFile(callsFile, '');
await writeFile(hook, `import { appendFileSync, readFileSync } from 'node:fs';
const originalNow = Date.now;
Date.now = () => originalNow() + (Number(readFileSync(${JSON.stringify(offsetFile)}, 'utf8')) || 0);
const original = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (String(url).startsWith('https://www.foxesscloud.com')) {
    const mode = readFileSync(${JSON.stringify(toggle)}, 'utf8');
    const pathname = new URL(String(url)).pathname;
    appendFileSync(${JSON.stringify(callsFile)}, originalNow() + ' ' + pathname + '\\n');
    if (mode === 'limit') {
      return new Response(JSON.stringify({ errno: 40404, msg: 'Too many attempts. Please try again later.' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (pathname === '/op/v3/device/scheduler/get') {
      return new Response(JSON.stringify({ errno: 0, result: { groups: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ errno: 0, result: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return original(url, options);
};`);

let child;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const calls = async () => (await readFile(callsFile, 'utf8')).trim().split('\n').filter(Boolean);
async function start() {
  child = spawn(process.execPath, ['--import', pathToFileURL(hook).href, 'linux/server.mjs'], {
    env: { ...process.env, OCTOPUS_HOST: '127.0.0.1', OCTOPUS_PORT: String(port), OCTOPUS_REMOTE_PORT: String(port + 1),
      OCTOPUS_STATE_DIR: root, OCTOPUS_WEB_ROOT: path.resolve('src') },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stderr.on('data', data => { output += data; });
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(`${origin}/api/health`)).ok) return; } catch { /* wait for boot */ }
    await sleep(50);
  }
  throw new Error('Mock server did not start: ' + output);
}
async function stop() { if (child && child.exitCode === null) { const ended = once(child, 'exit'); child.kill('SIGTERM'); await ended; } }
const fox = (pathname, body) => fetch(`${origin}/api/foxess`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: `https://www.foxesscloud.com${pathname}`, body })
});
const writeSchedule = label => fox('/op/v3/device/scheduler/enable', {
  deviceSN: 'dummy-device', isDefault: false,
  groups: [{ startHour: 1, startMinute: 0, endHour: 2, endMinute: 0, workMode: 'ForceCharge', extraParam: { fdSoc: label } }]
});
const readSchedule = () => fox('/op/v3/device/scheduler/get', { deviceSN: 'dummy-device' });
const status = () => fetch(`${origin}/api/integration-status`).then(response => response.json());
const guardFile = path.join(root, 'foxess-rate-limit.json');

try {
  await start();
  await fetch(`${origin}/api/native-config`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessRequired: false, credentials: { foxSN: 'dummy-device', foxToken: 'dummy-secret-token' } }) });

  // Two commands and two reads show the documented 2 second and 1 second floors.
  assert.equal((await writeSchedule('A')).status, 200, 'A normal command is accepted');
  assert.equal((await writeSchedule('B')).status, 200);
  await readSchedule();
  await fox('/op/v0/device/setting/get', { sn: 'dummy-device', key: 'WorkMode' });
  const timed = (await calls()).map(line => [Number(line.split(' ')[0]), line.split(' ')[1]]);
  const writes = timed.filter(row => row[1] === '/op/v3/device/scheduler/enable');
  const reads = timed.filter(row => row[1] !== '/op/v3/device/scheduler/enable');
  assert.equal(writes.length, 2);
  assert.ok(writes[1][0] - writes[0][0] >= 2_000, 'Commands stay at least two seconds apart');
  assert.ok(reads[1][0] - reads[0][0] >= 1_000, 'Queries stay at least one second apart');
  let snapshot = await status();
  assert.equal(snapshot.foxessCalls.callsToday, 4, 'The Pi counts every real outbound call');
  assert.equal(snapshot.foxessCalls.cooldownUntil, null);

  // errno 40404 pauses every FoxESS request instead of retrying within seconds.
  await writeFile(toggle, 'limit');
  const limited = await writeSchedule('C');
  assert.equal(limited.status, 429, 'errno 40404 returns a retryable pause to every client');
  assert.match(limited.headers.get('retry-after'), /^\d+$/);
  assert.match((await limited.json()).error, /rate limit/i);
  const afterLimit = (await calls()).length;
  assert.equal((await readSchedule()).status, 429);
  assert.equal((await writeSchedule('C')).status, 429);
  assert.equal((await calls()).length, afterLimit, 'The cooldown makes no further upstream call');
  snapshot = await status();
  assert.equal(snapshot.services.foxess.state, 'error');
  assert.match(snapshot.services.foxess.alert.message, /rate limit/i);
  assert.ok(snapshot.foxessCalls.cooldownUntil, 'The dashboard reports the cooldown');
  assert.equal(snapshot.foxessCalls.streak, 1);

  // A service restart must not reset the cooldown or the daily count.
  await stop();
  await start();
  assert.equal((await writeSchedule('C')).status, 429, 'A restart cannot restart requests during the cooldown');
  assert.equal((await calls()).length, afterLimit, 'A restart makes no extra call');
  const guardContents = await readFile(guardFile, 'utf8');
  assert.equal(guardContents.includes('dummy-secret-token'), false, 'The guard file holds no credential');
  if (process.platform !== 'win32') assert.equal((await stat(guardFile)).mode & 0o777, 0o600);

  // After the pause, requests resume and the incident reports recovery.
  const saved = JSON.parse(guardContents);
  await writeFile(offsetFile, String(Math.max(1, saved.limitedUntil - Date.now())));
  await writeFile(toggle, 'ok');
  assert.equal((await readSchedule()).status, 200, 'Requests resume when the cooldown ends');
  snapshot = await status();
  assert.equal(snapshot.services.foxess.state, 'ok');
  assert.equal(snapshot.foxessCalls.cooldownUntil, null);
  await stop();

  // A used daily allowance blocks commands but keeps telemetry reads available.
  const dayKey = new Date().toISOString().slice(0, 10);
  await writeFile(guardFile, JSON.stringify({ v: 1, limitedUntil: 0, streak: 0, day: dayKey, calls: 1_440 }));
  await start();
  const exhausted = await writeSchedule('D');
  assert.equal(exhausted.status, 429);
  assert.match((await exhausted.json()).error, /daily call allowance/i);
  assert.equal((await readSchedule()).status, 200, 'Telemetry keeps monitoring when the allowance is used');
  snapshot = await status();
  assert.equal(snapshot.foxessCalls.allowanceUsed, true);
  assert.equal(snapshot.foxessCalls.remainingToday, 0);
  await stop();
  console.log('Pi FoxESS call budget passed: 2 s command floor, 1 s query floor, errno 40404 pause with Retry-After, cooldown retained across restart, recovery, and daily-allowance command block (mock upstream).');
} finally {
  await stop();
  await rm(root, { recursive: true, force: true });
}
