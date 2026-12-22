import {
  IMAGE_FALLBACK_CHAIN,
  TEXT_FALLBACK_CHAIN,
  cleanPageWithAI,
  detectAndTranslatePage,
  detectPageTextBlocks,
  translatePagesBatch,
} from './geminiCore';
import type {
  CleanRequestParams,
  CleanResult,
  DetectAndTranslateParams,
  DetectAndTranslateResult,
  DetectRequestParams,
  DetectResult,
  TranslateBatchParams,
  TranslateBatchResult,
} from './geminiCore';
import {
  executeWithQuotaShield,
  fnv1aHash,
  getSessionCache,
  isAbortError,
  isDailyOrZeroQuotaError,
  parseApiKeyPool,
  setSessionCache,
} from './quotaShield';

export { isAbortError, isDailyOrZeroQuotaError, parseApiKeyPool };

export interface QuotaExecutionContext {
  apiKeys: string[];
  hasServerKey: boolean;
  autoWait?: boolean;
  signal?: AbortSignal;
  onCooldownTick?: (secLeft: number, detail: string) => void;
}

function buildModelOrder(preferred: string | undefined, defaults: string[]): string[] {
  const list: string[] = [];
  if (preferred && preferred.trim()) list.push(preferred.trim());
  for (const m of defaults) {
    if (!list.includes(m)) list.push(m);
  }
  return list;
}

export async function checkServerApiKeyStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/gemini/status');
    if (!res.ok) return false;
    const data = (await res.json()) as { hasServerKey?: boolean };
    return Boolean(data.hasServerKey);
  } catch {
    return false;
  }
}

export function formatGeminiErrorInThai(err: unknown): string {
  if (isAbortError(err)) {
    return 'หยุดการทำงานตามคำขอแล้ว';
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return 'API Key ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบคีย์ในแท็บ "ตั้งค่าและคลังศัพท์"';
  }
  if (isDailyOrZeroQuotaError(err)) {
    return 'โควต้ารายวันของโมเดล/คีย์นี้เต็มแล้ว (Daily Limit) สามารถเพิ่ม API Key สำรองในตั้งค่า หรือใช้โหมด Local ทำงานต่อได้ทันที';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'เกินขีดจำกัดการใช้งานชั่วคราว (Rate Limit / 429) เปิด "รอโควต้ารีเซ็ตอัตโนมัติ" หรือเพิ่มคีย์สำรองในตั้งค่าเพื่อให้รันต่อเนื่องได้';
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('overloaded')) {
    return 'โมเดล AI มีผู้ใช้งานหนาแน่นชั่วคราว (503) ระบบสลับโมเดลสำรองให้แล้ว กรุณารอสักครู่แล้วกดลองใหม่';
  }
  if (lower.includes('403') || lower.includes('permission_denied')) {
    return 'ไม่มีสิทธิ์เข้าถึงโมเดลนี้ กรุณาตรวจสอบสิทธิ์หรือเปลี่ยนโมเดลในตั้งค่า';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return 'ไม่สามารถเชื่อมต่อ Gemini API ได้ กรุณาตรวจสอบอินเทอร์เน็ตหรือ Proxy';
  }
  if (lower.includes('safety') || lower.includes('blocked')) {
    return 'เนื้อหาถูกจำกัดโดยตัวกรองความปลอดภัยของ AI กรุณาลองใช้โหมดคลีนไว (Local Clean) แทน';
  }
  if (lower.includes('ไม่พบ gemini_api_key')) {
    return msg;
  }
  return `เกิดข้อผิดพลาดจาก Gemini API: ${msg.slice(0, 180)}`;
}

async function postProxy<T>(
  endpoint: string,
  payload: unknown,
  signal?: AbortSignal
): Promise<T> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function runDetectTextBlocks(
  params: DetectRequestParams,
  ctx: QuotaExecutionContext
): Promise<DetectResult> {
  const cacheKey = `ocr:${fnv1aHash(params.imageBase64)}:${params.readingDirection}:${params.sourceLanguage}:${params.includeSfx !== false ? 1 : 0}`;
  const cached = getSessionCache<DetectResult>(cacheKey);
  if (cached) return cached;

  if (ctx.apiKeys.length > 0) {
    const models = buildModelOrder(params.model, TEXT_FALLBACK_CHAIN);
    const result = await executeWithQuotaShield<DetectResult>({
      apiKeys: ctx.apiKeys,
      models,
      autoWait: ctx.autoWait,
      signal: ctx.signal,
      onCooldownTick: ctx.onCooldownTick,
      task: (ai, model) => detectPageTextBlocks(ai, { ...params, model, exactModel: true }),
    });
    setSessionCache(cacheKey, result);
    return result;
  }
  if (ctx.hasServerKey) {
    const result = await postProxy<DetectResult>('/api/gemini/detect', params, ctx.signal);
    setSessionCache(cacheKey, result);
    return result;
  }
  throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
}

export async function runDetectAndTranslatePage(
  params: DetectAndTranslateParams,
  ctx: QuotaExecutionContext
): Promise<DetectAndTranslateResult> {
  const glossarySig = fnv1aHash(
    params.glossary.map((g) => `${g.source}=${g.target}`).join('|')
  );
  const ctxSig = fnv1aHash(params.rollingSummary || '');
  const cacheKey = `ocr_tr:${fnv1aHash(params.imageBase64)}:${params.readingDirection}:${params.sourceLanguage}:${params.tonePreset}:${params.includeSfx !== false ? 1 : 0}:${glossarySig}:${ctxSig}`;
  const cached = getSessionCache<DetectAndTranslateResult>(cacheKey);
  if (cached) return cached;

  if (ctx.apiKeys.length > 0) {
    const models = buildModelOrder(params.model, TEXT_FALLBACK_CHAIN);
    const result = await executeWithQuotaShield<DetectAndTranslateResult>({
      apiKeys: ctx.apiKeys,
      models,
      autoWait: ctx.autoWait,
      signal: ctx.signal,
      onCooldownTick: ctx.onCooldownTick,
      task: (ai, model) => detectAndTranslatePage(ai, { ...params, model, exactModel: true }),
    });
    setSessionCache(cacheKey, result);
    return result;
  }
  if (ctx.hasServerKey) {
    const result = await postProxy<DetectAndTranslateResult>(
      '/api/gemini/detect-translate',
      params,
      ctx.signal
    );
    setSessionCache(cacheKey, result);
    return result;
  }
  throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
}

export async function runCleanPageWithAI(
  params: CleanRequestParams,
  ctx: QuotaExecutionContext
): Promise<CleanResult> {
  if (ctx.apiKeys.length > 0) {
    const models = buildModelOrder(params.model, IMAGE_FALLBACK_CHAIN);
    return executeWithQuotaShield<CleanResult>({
      apiKeys: ctx.apiKeys,
      models,
      autoWait: false, // Image cleaning falls back immediately to 100% local inpainting on quota wall
      maxWaitCycles: 1,
      signal: ctx.signal,
      onCooldownTick: ctx.onCooldownTick,
      task: (ai, model) => cleanPageWithAI(ai, { ...params, model, exactModel: true }),
    });
  }
  if (ctx.hasServerKey) {
    return postProxy<CleanResult>('/api/gemini/clean', params, ctx.signal);
  }
  throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
}

export async function runTranslatePagesBatch(
  params: TranslateBatchParams,
  ctx: QuotaExecutionContext
): Promise<TranslateBatchResult> {
  const payloadSig = fnv1aHash(JSON.stringify(params.pages));
  const glossarySig = fnv1aHash(
    params.glossary.map((g) => `${g.source}=${g.target}`).join('|')
  );
  const cacheKey = `tr:${payloadSig}:${params.sourceLanguage}:${params.tonePreset}:${glossarySig}:${fnv1aHash(params.rollingSummary || '')}`;
  const cached = getSessionCache<TranslateBatchResult>(cacheKey);
  if (cached) return cached;

  if (ctx.apiKeys.length > 0) {
    const models = buildModelOrder(params.model, TEXT_FALLBACK_CHAIN);
    const result = await executeWithQuotaShield<TranslateBatchResult>({
      apiKeys: ctx.apiKeys,
      models,
      autoWait: ctx.autoWait,
      signal: ctx.signal,
      onCooldownTick: ctx.onCooldownTick,
      task: (ai, model) => translatePagesBatch(ai, { ...params, model, exactModel: true }),
    });
    setSessionCache(cacheKey, result);
    return result;
  }
  if (ctx.hasServerKey) {
    const result = await postProxy<TranslateBatchResult>(
      '/api/gemini/translate',
      params,
      ctx.signal
    );
    setSessionCache(cacheKey, result);
    return result;
  }
  throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
}
