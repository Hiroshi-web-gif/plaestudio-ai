import { GoogleGenAI } from '@google/genai';

export interface QuotaShieldOptions<T> {
  apiKeys: string[];
  models: string[];
  autoWait?: boolean;
  maxWaitCycles?: number;
  signal?: AbortSignal;
  onCooldownTick?: (secLeft: number, detail: string) => void;
  task: (ai: GoogleGenAI, model: string) => Promise<T>;
}

type CooldownReason = 'rpm' | 'overload' | 'daily' | 'unavailable';

interface HealthEntry {
  cooldownUntil: number;
  reason: CooldownReason;
}

const healthLedger = new Map<string, HealthEntry>();
const lastRequestByKey = new Map<string, number>();
let rrCursor = 0;

// Session cache for OCR / translation JSON responses (prevents repeat API calls)
const MAX_CACHE_ENTRIES = 60;
const sessionCache = new Map<string, unknown>();

export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  const len = input.length;
  // Mix length + sampled characters for very large base64 strings so hashing stays <1ms
  const step = len > 8000 ? Math.floor(len / 2000) : 1;
  for (let i = 0; i < len; i += step) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= len;
  return (hash >>> 0).toString(16);
}

export function getSessionCache<T>(key: string): T | undefined {
  if (!sessionCache.has(key)) return undefined;
  const val = sessionCache.get(key) as T;
  // Refresh LRU order
  sessionCache.delete(key);
  sessionCache.set(key, val);
  return val;
}

export function setSessionCache<T>(key: string, value: T): void {
  if (sessionCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = sessionCache.keys().next().value;
    if (oldest !== undefined) sessionCache.delete(oldest);
  }
  sessionCache.set(key, value);
}

export function parseApiKeyPool(primaryKey: string, extraKeys?: string): string[] {
  const raw = [primaryKey || '', extraKeys || ''].join('\n');
  const tokens = raw.split(/[\r\n,;]+/);
  const seen = new Set<string>();
  const pool: string[] = [];
  for (const t of tokens) {
    const k = t.trim();
    if (k.length >= 12 && !seen.has(k)) {
      seen.add(k);
      pool.push(k);
    }
  }
  return pool;
}

function pairKey(apiKey: string, model: string): string {
  return `${fnv1aHash(apiKey)}::${model}`;
}

export function isAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
    return true;
  }
  return false;
}

export function isAuthInvalidError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('invalid api key') ||
    msg.includes('unauthenticated') ||
    /\b401\b/.test(msg)
  );
}

export function isModelUnavailableError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('not found') ||
    msg.includes('is not supported') ||
    msg.includes('does not exist') ||
    msg.includes('unknown model') ||
    msg.includes('model not available') ||
    (msg.includes('permission') && msg.includes('model'))
  );
}

export function isRateLimitError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests')
  );
}

export function isDailyOrZeroQuotaError(err: unknown): boolean {
  if (!isRateLimitError(err)) return false;
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('perday') ||
    msg.includes('per_day') ||
    msg.includes('per day') ||
    msg.includes('daily') ||
    msg.includes('limit: 0') ||
    msg.includes('limit:0')
  );
}

export function isOverloadError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('deadline_exceeded') ||
    /\b(500|502|504)\b/.test(msg)
  );
}

export function parseRetryDelayMs(err: unknown, fallbackMs = 28_000): number {
  const msg = String(err instanceof Error ? err.message : err);
  const m1 = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  const m2 = msg.match(/retry\s+in\s+(\d+(?:\.\d+)?)s/i);
  const m3 = msg.match(/(\d+(?:\.\d+)?)\s*seconds?/i);
  const rawSec = m1?.[1] ?? m2?.[1] ?? m3?.[1];
  if (rawSec) {
    const ms = Math.round(parseFloat(rawSec) * 1000) + 1500;
    return Math.max(4_000, Math.min(65_000, ms));
  }
  return fallbackMs;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('ยกเลิกการทำงานแล้ว', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('ยกเลิกการทำงานแล้ว', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Executes a Gemini API task across a pool of API keys and prioritized models:
 * - Skips pairs currently in cooldown (404 / daily limit:0 / rpm / 503 overload)
 * - Smoothly paces bursts per key (adaptive RPM shield)
 * - Rotates round-robin across multiple keys automatically
 * - If all pairs hit temporary RPM/503 limits and autoWait is enabled, counts down
 *   until the earliest reset window and resumes hands-free without failing!
 */
export async function executeWithQuotaShield<T>(opts: QuotaShieldOptions<T>): Promise<T> {
  const { apiKeys, models, signal, task } = opts;
  const autoWait = opts.autoWait !== false;
  const maxWaitCycles = autoWait ? opts.maxWaitCycles ?? 15 : 1;

  if (apiKeys.length === 0) {
    throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
  }
  if (models.length === 0) {
    throw new Error('ไม่พบโมเดล Gemini ที่พร้อมใช้งาน');
  }

  const minGapMs = apiKeys.length >= 2 ? 350 : 1100;
  let lastError: unknown;

  for (let cycle = 0; cycle < maxWaitCycles; cycle++) {
    if (signal?.aborted) {
      throw new DOMException('ยกเลิกการทำงานแล้ว', 'AbortError');
    }

    const now = Date.now();
    const startKeyIdx = rrCursor % apiKeys.length;
    rrCursor = (rrCursor + 1) % 100000;

    // Build candidate list prioritizing healthy models & round-robin keys
    const pairs: { apiKey: string; model: string; pk: string }[] = [];
    for (const model of models) {
      for (let k = 0; k < apiKeys.length; k++) {
        const apiKey = apiKeys[(startKeyIdx + k) % apiKeys.length];
        pairs.push({ apiKey, model, pk: pairKey(apiKey, model) });
      }
    }

    let attemptedAny = false;
    for (const pair of pairs) {
      if (signal?.aborted) {
        throw new DOMException('ยกเลิกการทำงานแล้ว', 'AbortError');
      }

      const health = healthLedger.get(pair.pk);
      if (health && health.cooldownUntil > Date.now()) {
        continue;
      }

      attemptedAny = true;

      // Adaptive RPM pacing per API key
      const keyHash = fnv1aHash(pair.apiKey);
      const lastAt = lastRequestByKey.get(keyHash) ?? 0;
      const elapsed = Date.now() - lastAt;
      if (elapsed < minGapMs) {
        await abortableSleep(minGapMs - elapsed, signal);
      }
      lastRequestByKey.set(keyHash, Date.now());

      try {
        const ai = new GoogleGenAI({ apiKey: pair.apiKey });
        const result = await task(ai, pair.model);
        healthLedger.delete(pair.pk);
        return result;
      } catch (err) {
        if (isAbortError(err)) throw err;
        lastError = err;

        if (isAuthInvalidError(err)) {
          if (apiKeys.length === 1) throw err;
          // Mark all models on this invalid key unavailable for 24h and keep rotating
          const until = Date.now() + 24 * 60 * 60 * 1000;
          for (const m of models) {
            healthLedger.set(pairKey(pair.apiKey, m), {
              cooldownUntil: until,
              reason: 'unavailable',
            });
          }
          continue;
        }

        if (isModelUnavailableError(err)) {
          healthLedger.set(pair.pk, {
            cooldownUntil: Date.now() + 24 * 60 * 60 * 1000,
            reason: 'unavailable',
          });
          continue;
        }

        if (isDailyOrZeroQuotaError(err)) {
          healthLedger.set(pair.pk, {
            cooldownUntil: Date.now() + 6 * 60 * 60 * 1000,
            reason: 'daily',
          });
          continue;
        }

        if (isOverloadError(err)) {
          healthLedger.set(pair.pk, {
            cooldownUntil: Date.now() + 18_000,
            reason: 'overload',
          });
          continue;
        }

        if (isRateLimitError(err)) {
          healthLedger.set(pair.pk, {
            cooldownUntil: Date.now() + parseRetryDelayMs(err, 28_000),
            reason: 'rpm',
          });
          continue;
        }

        // Non-quota logic/safety/parse error: surface immediately
        throw err;
      }
    }

    // No pair succeeded in this pass — check if any temporary cooldowns can reset soon
    let earliestTempUntil = Infinity;
    for (const pair of pairs) {
      const h = healthLedger.get(pair.pk);
      if (!h) continue;
      const rem = h.cooldownUntil - Date.now();
      if ((h.reason === 'rpm' || h.reason === 'overload') && rem > 0 && rem <= 90_000) {
        if (h.cooldownUntil < earliestTempUntil) earliestTempUntil = h.cooldownUntil;
      }
    }

    if (!autoWait || !Number.isFinite(earliestTempUntil) || cycle >= maxWaitCycles - 1) {
      break;
    }

    let waitMs = Math.max(2_000, Math.min(65_000, earliestTempUntil - now + 500));
    const endWait = Date.now() + waitMs;
    while (Date.now() < endWait) {
      const remMs = endWait - Date.now();
      const secLeft = Math.max(1, Math.ceil(remMs / 1000));
      opts.onCooldownTick?.(secLeft, 'รอรีเซ็ตโควต้ารายนาทีอัตโนมัติ');
      await abortableSleep(Math.min(1000, remMs), signal);
    }

    if (!attemptedAny && earliestTempUntil === Infinity) {
      break;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('โควต้าทุกโมเดลและทุกคีย์เต็มชั่วคราว (LIMIT/429)');
}
