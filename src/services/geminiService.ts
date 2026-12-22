import { GoogleGenAI } from '@google/genai';
import {
  cleanPageWithAI,
  detectPageTextBlocks,
  translatePagesBatch,
} from './geminiCore';
import type {
  CleanRequestParams,
  CleanResult,
  DetectRequestParams,
  DetectResult,
  TranslateBatchParams,
  TranslateBatchResult,
} from './geminiCore';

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
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return 'API Key ไม่ถูกต้องหรือหมดอายุ กรุณาตรวจสอบคีย์ในแท็บ "ตั้งค่าและคลังศัพท์"';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'เกินขีดจำกัดการใช้งาน (Rate Limit / Quota 429) กรุณารอสักครู่แล้วกดลองใหม่ หรือสลับไปใช้ "คลีนไว Local"';
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('overloaded')) {
    return 'โมเดล AI มีผู้ใช้งานหนาแน่นชั่วคราว (503) ระบบลองสลับโมเดลสำรองแล้ว กรุณารอสักครู่แล้วกดลองใหม่';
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

async function postProxy<T>(endpoint: string, payload: unknown): Promise<T> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function runDetectTextBlocks(
  params: DetectRequestParams,
  apiKey: string,
  hasServerKey: boolean
): Promise<DetectResult> {
  const trimmedKey = apiKey.trim();
  if (trimmedKey) {
    const ai = new GoogleGenAI({ apiKey: trimmedKey });
    return detectPageTextBlocks(ai, params);
  }
  if (hasServerKey) {
    return postProxy<DetectResult>('/api/gemini/detect', params);
  }
  throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
}

export async function runCleanPageWithAI(
  params: CleanRequestParams,
  apiKey: string,
  hasServerKey: boolean
): Promise<CleanResult> {
  const trimmedKey = apiKey.trim();
  if (trimmedKey) {
    const ai = new GoogleGenAI({ apiKey: trimmedKey });
    return cleanPageWithAI(ai, params);
  }
  if (hasServerKey) {
    return postProxy<CleanResult>('/api/gemini/clean', params);
  }
  throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
}

export async function runTranslatePagesBatch(
  params: TranslateBatchParams,
  apiKey: string,
  hasServerKey: boolean
): Promise<TranslateBatchResult> {
  const trimmedKey = apiKey.trim();
  if (trimmedKey) {
    const ai = new GoogleGenAI({ apiKey: trimmedKey });
    return translatePagesBatch(ai, params);
  }
  if (hasServerKey) {
    return postProxy<TranslateBatchResult>('/api/gemini/translate', params);
  }
  throw new Error('ไม่พบ GEMINI_API_KEY กรุณากรอก API Key ในแท็บ "ตั้งค่าและคลังศัพท์"');
}
