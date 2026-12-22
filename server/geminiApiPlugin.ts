import { GoogleGenAI } from '@google/genai';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import {
  cleanPageWithAI,
  detectAndTranslatePage,
  detectPageTextBlocks,
  translatePagesBatch,
} from '../src/services/geminiCore';
import type {
  CleanRequestParams,
  DetectAndTranslateParams,
  DetectRequestParams,
  TranslateBatchParams,
} from '../src/services/geminiCore';

const MAX_BODY_BYTES = 25 * 1024 * 1024; // 25MB

function getServerApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();
}

function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;

    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('ขนาดไฟล์ภาพใหญ่เกินขีดจำกัด 25MB'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(raw ? (JSON.parse(raw) as T) : ({} as T));
      } catch {
        reject(new Error('รูปแบบข้อมูล JSON ไม่ถูกต้อง'));
      }
    });

    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

export function geminiApiPlugin(): Plugin {
  return {
    name: 'plaestudio-gemini-api-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = (req.url || '').split('?')[0];
        if (!url.startsWith('/api/gemini/')) {
          return next();
        }

        if (url === '/api/gemini/status' && req.method === 'GET') {
          const key = getServerApiKey();
          return sendJson(res, 200, { hasServerKey: Boolean(key) });
        }

        if (req.method !== 'POST') {
          return sendJson(res, 405, { error: 'Method Not Allowed' });
        }

        const apiKey = getServerApiKey();
        if (!apiKey) {
          return sendJson(res, 401, {
            error:
              'ไม่พบ GEMINI_API_KEY บนเซิร์ฟเวอร์ กรุณาตั้งค่า API Key ในแท็บ "ตั้งค่าและคลังศัพท์"',
          });
        }

        const ai = new GoogleGenAI({ apiKey });

        try {
          if (url === '/api/gemini/detect') {
            const body = await readJsonBody<DetectRequestParams>(req);
            const result = await detectPageTextBlocks(ai, body);
            return sendJson(res, 200, result);
          }

          if (url === '/api/gemini/detect-translate') {
            const body = await readJsonBody<DetectAndTranslateParams>(req);
            const result = await detectAndTranslatePage(ai, body);
            return sendJson(res, 200, result);
          }

          if (url === '/api/gemini/clean') {
            const body = await readJsonBody<CleanRequestParams>(req);
            const result = await cleanPageWithAI(ai, body);
            return sendJson(res, 200, result);
          }

          if (url === '/api/gemini/translate') {
            const body = await readJsonBody<TranslateBatchParams>(req);
            const result = await translatePagesBatch(ai, body);
            return sendJson(res, 200, result);
          }

          return sendJson(res, 404, { error: 'ไม่พบ endpoint ที่ระบุ' });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`[geminiApiPlugin] ${url} error:`, message);
          return sendJson(res, 500, { error: message });
        }
      });
    },
  };
}
