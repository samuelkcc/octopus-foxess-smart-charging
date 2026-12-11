// Copyright (C) 2026 SCKC. GPL-3.0-or-later.
// Mock tests for the FoxESS call allowance, frequency floor, and 40404 backoff.
import assert from 'node:assert/strict';

import {
  FoxessRateGuard,
  FOX_DAILY_CALL_LIMIT,
  FOX_BACKOFF_MAX_MS,
  foxDailyAllowanceError,
  foxRateLimitError,
  isFoxRateLimit,
  isFoxRateLimitPacket
} from '../linux/foxess-rate-limit.mjs';

assert.equal(isFoxRateLimit({ data: { errno: 40404, msg: 'Too many attempts. Please try again later.' } }), true,
  'errno 40404 is the documented limit response');
assert.equal(isFoxRateLimit({ status: 429 }), true, 'HTTP 429 is a limit response');
assert.equal(isFoxRateLimit({ data: { errno: 40404 } }), true, 'The code alone identifies the limit');
assert.equal(isFoxRateLimit({ data: { errno: 0, result: { groups: [] } } }), false);
assert.equal(isFoxRateLimit({ data: { errno: 1, msg: 'Device offline.' } }), false, 'Other rejections are not limits');
assert.equal(isFoxRateLimit({ data: { errno: 1, msg: 'The daily allowance is used.' } }), true);
assert.equal(isFoxRateLimitPacket({ status: 200, text: '{"errno":40404}' }), true);
assert.equal(isFoxRateLimitPacket({ status: 200, text: 'not json' }), false, 'An unreadable body is a plain failure');

let now = 1_767_000_000_000;
const writes = [];
const guard = new FoxessRateGuard({ now: () => now, persist: async state => { writes.push({ ...state }); } });
assert.equal(guard.limited(), false);
assert.equal(await guard.noteLimit(), 60_000, 'The first limit pauses one minute');
assert.equal(guard.limited(), true);
assert.equal(guard.retryAfterMs(), 60_000);
now += 60_000;
assert.equal(await guard.noteLimit(), 120_000, 'Repeated limits use bounded exponential backoff');
for (let repeat = 0; repeat < 8; repeat++) { now += 60_000; await guard.noteLimit(); }
assert.ok(guard.retryAfterMs() <= FOX_BACKOFF_MAX_MS, 'Backoff stays bounded');
assert.deepEqual(writes.at(-1), guard.record(), 'Every limit persists the cooldown');

now += FOX_BACKOFF_MAX_MS;
await guard.noteSuccess();
assert.equal(guard.streak, 0, 'A success after the cooldown clears the escalation');

const clockGuard = new FoxessRateGuard({ now: () => now, persist: async () => {} });
for (let call = 0; call < FOX_DAILY_CALL_LIMIT; call++) await clockGuard.noteCall();
assert.equal(clockGuard.allowanceUsed(), true, 'One inverter has 1,440 calls per day');
assert.equal(clockGuard.publicState().remainingToday, 0);
assert.equal(clockGuard.publicState().callsToday, FOX_DAILY_CALL_LIMIT);
now += 86_400_000;
assert.equal(clockGuard.allowanceUsed(), false, 'The allowance returns on the next day');
assert.equal(clockGuard.publicState().callsToday, 0);

const restarted = new FoxessRateGuard({ now: () => now, saved: writes.at(-1), persist: async () => {} });
assert.equal(restarted.streak, writes.at(-1).streak, 'A restart retains the escalation');
const invalid = new FoxessRateGuard({ now: () => now, saved: { streak: -5, calls: 'many', limitedUntil: 'soon' }, persist: async () => {} });
assert.deepEqual([invalid.streak, invalid.calls, invalid.limitedUntil], [0, 0, 0], 'Damaged saved state cannot block requests');

const limitError = foxRateLimitError(90_001, 'write');
assert.equal(limitError.statusCode, 429);
assert.equal(limitError.retryAfterMs, 90_001);
assert.match(limitError.message, /rate limit/i);
const allowanceError = foxDailyAllowanceError(3_600_000);
assert.equal(allowanceError.statusCode, 429);
assert.match(allowanceError.message, /daily call allowance/i);

console.log('FoxESS limit detection, bounded backoff, cooldown persistence, daily allowance count, day rollover, and pause messages passed (mock clock).');
