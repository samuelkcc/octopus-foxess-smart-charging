// Copyright (C) 2026 SCKC. GPL-3.0-or-later.
// FoxESS Cloud states two limits: 1,440 calls per inverter per day, and one query per
// second or one write every two seconds. errno 40404 reports either limit.
export const FOX_RATE_LIMIT_ERRNO = 40404;
export const FOX_QUERY_MIN_INTERVAL_MS = 1_000;
export const FOX_WRITE_MIN_INTERVAL_MS = 2_000;
export const FOX_DAILY_CALL_LIMIT = 1_440;
export const FOX_BACKOFF_BASE_MS = 60_000;
export const FOX_BACKOFF_MAX_MS = 15 * 60_000;
// Save the running count at this step so a service restart does not lose the day.
export const FOX_CALL_PERSIST_STEP = 25;

const limitText = /too many attempts|request exceeds the limit|rate.?limit|allowance|quota/i;

export function isFoxRateLimit({ status, data } = {}) {
  if (Number(status) === 429) return true;
  if (Number(data?.errno) === FOX_RATE_LIMIT_ERRNO) return true;
  const rejected = data?.errno !== undefined && Number(data.errno) !== 0;
  return rejected && limitText.test(String(data?.msg || ''));
}

export function parseFoxBody(packet = {}) {
  try { return JSON.parse(packet.text); } catch { /* A non-JSON body stays an HTTP failure. */ }
  return null;
}

export function isFoxRateLimitPacket(packet = {}) {
  return isFoxRateLimit({ status: packet.status, data: parseFoxBody(packet) });
}

export function foxRateLimitError(retryAfterMs, scope = 'requests') {
  const seconds = Math.max(1, Math.ceil((Number(retryAfterMs) || 0) / 1000));
  return Object.assign(new Error(`FoxESS rate limit reached. FoxESS ${scope} pause for ${seconds} seconds.`),
    { statusCode: 429, rateLimited: true, retryAfterMs: Number(retryAfterMs) || 0 });
}

export function foxDailyAllowanceError(retryAfterMs, scope = 'write') {
  const hours = Math.max(1, Math.ceil((Number(retryAfterMs) || 0) / 3_600_000));
  return Object.assign(new Error(`The FoxESS daily call allowance is used. FoxESS ${scope} pause for ${hours} hours.`),
    { statusCode: 429, rateLimited: true, retryAfterMs: Number(retryAfterMs) || 0 });
}

// Bounded exponential backoff. Short retries do not refill an exhausted daily allowance.
export class FoxessRateGuard {
  constructor({ now = Date.now, saved = null, persist = async () => {}, dailyLimit = FOX_DAILY_CALL_LIMIT } = {}) {
    Object.assign(this, { now, persist, dailyLimit });
    this.limitedUntil = Number(saved?.limitedUntil) || 0;
    this.streak = Number.isSafeInteger(saved?.streak) && saved.streak > 0 ? saved.streak : 0;
    this.day = String(saved?.day || '');
    this.calls = Number.isSafeInteger(saved?.calls) && saved.calls > 0 ? saved.calls : 0;
    this.rollover();
  }
  static dayKey(at) { return new Date(at).toISOString().slice(0, 10); }
  rollover() {
    const day = FoxessRateGuard.dayKey(this.now());
    if (this.day !== day) { this.day = day; this.calls = 0; }
    return day;
  }
  retryAfterMs() { return Math.max(0, this.limitedUntil - this.now()); }
  limited() { return this.retryAfterMs() > 0; }
  allowanceUsed() { this.rollover(); return this.calls >= this.dailyLimit; }
  msUntilNextDay() { return 86_400_000 - (this.now() % 86_400_000); }
  record() {
    return { v: 1, limitedUntil: this.limitedUntil, streak: this.streak, day: this.day, calls: this.calls };
  }
  async noteCall() {
    this.rollover();
    this.calls += 1;
    // Keep routine counting in RAM. Persist each step and the allowance boundary.
    if (this.calls % FOX_CALL_PERSIST_STEP === 0 || this.calls === this.dailyLimit) {
      await this.persist(this.record());
    }
  }
  async noteLimit() {
    this.rollover();
    const backoffMs = Math.min(FOX_BACKOFF_MAX_MS, FOX_BACKOFF_BASE_MS * (2 ** this.streak));
    this.streak += 1;
    this.limitedUntil = this.now() + backoffMs;
    await this.persist(this.record());
    return backoffMs;
  }
  async noteSuccess() {
    if (this.streak && this.now() >= this.limitedUntil) {
      this.streak = 0;
      await this.persist(this.record());
    }
  }
  publicState() {
    this.rollover();
    const retryAfterMs = this.retryAfterMs();
    return {
      day: this.day,
      callsToday: this.calls,
      dailyLimit: this.dailyLimit,
      remainingToday: Math.max(0, this.dailyLimit - this.calls),
      allowanceUsed: this.calls >= this.dailyLimit,
      cooldownUntil: retryAfterMs ? new Date(this.limitedUntil).toISOString() : null,
      retryAfterMs,
      streak: this.streak
    };
  }
}
