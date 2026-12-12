import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { RequestBudget } from '../linux/request-budget.mjs';

let now = 1_000_000;
const sleeps = [];
const values = new Map([['octopusOutboundNextAtV1', String(now + 600_000)]]);
class ClockBudget extends RequestBudget {
  constructor(options) { super({ ...options, now: () => now, sleep: async ms => { sleeps.push(ms); now += ms; } }); }
}
const context = vm.createContext({ window: { RequestBudget: ClockBudget }, navigator: {},
  foxRefreshInterval: 3600, Date,
  localStorage: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) } });
vm.runInContext(await readFile('src/request-policy.js', 'utf8'), context);
const policy = context.window.requestPolicy;
const url = 'https://api.octopus.energy/v1/graphql/';
const auth = { body: JSON.stringify({ query: 'mutation { obtainKrakenToken { token } }' }) };
let calls = 0;
await policy.run(url, auth, async () => ++calls);
await policy.run(url, auth, async () => ++calls);
await policy.run(url, { body: '{"query":"query getGoData"}' }, async () => ++calls);
assert.equal(calls, 2, 'Cached authentication still avoids a repeated request');
assert.deepEqual(sleeps, [], 'Web login ignores the obsolete artificial 60-second request clock');
await policy.octopus.defer(120_000);
await policy.run(url, { body: '{"query":"query afterLimit"}' }, async () => ++calls);
assert.deepEqual(sleeps, [120_000], 'A real API cooldown is still honoured');
context.window.linuxRuntime = true;
await policy.run(url, auth, async () => ++calls);
assert.equal(calls, 4, 'Pi and desktop calls continue to use their server policy');
context.window.linuxRuntime = false;
const proxiedAuth = {body:JSON.stringify({url,body:{query:'mutation { obtainKrakenToken { token } }'}})};
await policy.run('https://script.google.com/macros/s/example/exec',proxiedAuth,async()=>++calls);
await policy.run('https://script.google.com/macros/s/example/exec',proxiedAuth,async()=>++calls);
assert.equal(calls,5,'Relayed authentication is also coalesced and cached');

// FoxCloud allows one query per second and one write every two seconds for one key.
context.window.linuxRuntime = false;
let foxReads = 0;
let foxWrites = 0;
const relay = 'https://script.google.com/macros/s/example/exec';
const foxRead = sn => policy.run(relay,
  { body: JSON.stringify({ url: 'https://www.foxesscloud.com/op/v0/device/real/query', body: { sn, variables: ['SoC'] } }) },
  async () => ({ errno: 0, result: [{ datas: [{ variable: 'SoC', value: 60 }] }] }));
await foxRead('first');
assert.equal(++foxReads, 1);
const readsBefore = sleeps.length;
await foxRead('second');
assert.equal(++foxReads, 2, 'A different query still runs');
assert.deepEqual(sleeps.slice(readsBefore), [1_200], 'The browser keeps queries one second apart');
let scheduleReads = 0;
const schedule = (freshSchedule = false) => policy.run(relay,
  { body: JSON.stringify({ url: 'https://www.foxesscloud.com/op/v3/device/scheduler/get', freshSchedule }) },
  async () => ++scheduleReads);
assert.equal(await schedule(), 1);
assert.equal(await schedule(), 1);
assert.equal(await schedule(true), 2, 'Resume and ambiguous writes bypass the browser cache');
const foxWrite = () => policy.run(relay,
  { body: JSON.stringify({ url: 'https://www.foxesscloud.com/op/v3/device/scheduler/enable', body: { groups: [] } }) },
  async () => ({ errno: 0 }));
await foxWrite();
const writesBefore = sleeps.length;
await foxWrite();
assert.ok(sleeps.slice(writesBefore).at(-1) >= 2_200, 'The browser keeps writes two seconds apart');
console.log('Web login has no artificial wait, preserves auth caching and real cooldowns, and keeps browser FoxESS calls inside the documented cadence.');
