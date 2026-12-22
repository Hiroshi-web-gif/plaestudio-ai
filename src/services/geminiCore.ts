import { GoogleGenAI, Modality, Type } from '@google/genai';
import type {
  BlockCategory,
  CleaningScope,
  DetectedRawBlock,
  GlossaryEntry,
  ReadingDirection,
  SourceLanguage,
  TonePreset,
} from '../types/studio';
import { TONE_PRESETS } from '../types/studio';

export interface DetectRequestParams {
  imageBase64: string;
  mimeType: string;
  readingDirection: ReadingDirection;
  sourceLanguage: SourceLanguage;
  includeSfx?: boolean;
  model?: string;
  exactModel?: boolean;
}

export interface DetectAndTranslateParams {
  imageBase64: string;
  mimeType: string;
  readingDirection: ReadingDirection;
  sourceLanguage: SourceLanguage;
  tonePreset: TonePreset;
  glossary: GlossaryEntry[];
  rollingSummary?: string;
  includeSfx?: boolean;
  model?: string;
  exactModel?: boolean;
}

export interface DetectAndTranslateResult {
  blocks: (DetectedRawBlock & { translatedText: string })[];
  rollingSummary: string;
  usedModel: string;
}

export interface CleanRequestParams {
  imageBase64: string;
  mimeType: string;
  cleaningScope?: CleaningScope;
  customPrompt?: string;
  model?: string;
  exactModel?: boolean;
}

export interface TranslatePageInput {
  pageId: string;
  pageName: string;
  blocks: {
    id: string;
    category: BlockCategory;
    originalText: string;
    isVertical: boolean;
  }[];
}

export interface TranslateBatchParams {
  pages: TranslatePageInput[];
  sourceLanguage: SourceLanguage;
  tonePreset: TonePreset;
  glossary: GlossaryEntry[];
  rollingSummary?: string;
  model?: string;
  exactModel?: boolean;
}

export interface TranslateBatchResult {
  rollingSummary: string;
  pages: {
    pageId: string;
    translations: {
      blockId: string;
      translatedText: string;
    }[];
  }[];
  usedModel: string;
}

export interface DetectResult {
  blocks: DetectedRawBlock[];
  usedModel: string;
}

export interface CleanResult {
  imageDataUrl: string;
  mimeType: string;
  usedModel: string;
}

export const TEXT_FALLBACK_CHAIN = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-helium',
  'gemini-flash-lite-latest',
  'gemini-2.0-flash',
];
export const IMAGE_FALLBACK_CHAIN = [
  'gemini-nano-banana-3',
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-2.5-flash-image',
];

export const CLEAN_PROMPT_FULL = `Act as a professional manga/manhwa redrawer and cleaner. Perform high-precision text removal and seamless inpainting on this comic page.

STRICT REMOVAL RULES:
1. Completely erase ALL text across the entire image: dialogue inside speech bubbles, thought bubbles, narration boxes, tiny furigana/sub-text, floating commentary text outside bubbles, and sound effects (SFX/onomatopoeia).
2. Leave ZERO faint strokes, ghosting, smudges, blurry gray blotches, or garbled pseudo-characters behind.

SEAMLESS INPAINTING & REDRAWING RULES:
1. Inside solid speech bubbles: Fill with a completely uniform, clean, artifact-free solid color matching the exact original bubble interior (pure clean white #FFFFFF for white bubbles, pure clean black #000000 for black bubbles, or exact smooth gradient if colored).
2. Over artwork, backgrounds, and screentones: Reconstruct and redraw the hidden underlying artwork naturally. Perfectly match the original ink line weight, halftone/screentone dot patterns, speed lines, shading, lighting, and color gradients of the surrounding pixels.
3. Keep all speech bubble borders, tails, and panel frames sharp and intact.

ABSOLUTE PRESERVATION LOCK (DO NOT VIOLATE):
- Keep the exact same image dimensions, framing, zoom level, and pixel alignment.
- DO NOT alter, re-render, smooth, or shift any character faces, eyes, hair, expressions, clothing, or untouched artwork.
- DO NOT change the overall color palette, contrast, brightness, or art style.
- DO NOT add any new text, symbols, or watermarks.`;

export const CLEAN_PROMPT_KEEP_SFX = `Act as a professional manga/manhwa cleaner. Remove ONLY dialogue, narration, and conversational text from this comic page while keeping all artwork and artistic sound effects intact.

WHAT TO REMOVE:
- All text inside speech bubbles, thought bubbles, shout bubbles, and narration boxes (including small furigana and whisper text).
- Any small floating dialogue text outside bubbles.

WHAT TO KEEP 100% UNTOUCHED:
- KEEP all stylized sound effects (SFX / onomatopoeia) and background signage artwork completely intact.
- KEEP all speech bubble outlines, tails, panel borders, character faces, eyes, screentones, and lineart 100% identical to the original image.

CLEANING QUALITY:
- Clean bubble interiors to a spotless, uniform solid color matching the original bubble background with zero ghosting or leftover ink smudges.
- Where text slightly overlaps bubble borders or gradients, seamlessly reconstruct the clean border line and background texture.
- Maintain exact pixel alignment, resolution, contrast, and color tone. Do NOT add any new text or artifacts.`;

export const CLEAN_PROMPT = CLEAN_PROMPT_FULL;

export function getCleaningPrompt(scope: CleaningScope = 'all'): string {
  return scope === 'keep_sfx' ? CLEAN_PROMPT_KEEP_SFX : CLEAN_PROMPT_FULL;
}

function isModelUnavailableError(err: unknown): boolean {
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

function isTemporaryOverloadError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('deadline_exceeded')
  );
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callWithModelFallback<T>(
  candidates: string[],
  fn: (model: string) => Promise<T>,
  fallbackMessage: string
): Promise<T> {
  let lastError: unknown;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const hasNext = i < candidates.length - 1;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await fn(model);
      } catch (err) {
        lastError = err;
        // Retry same model once on transient 503 high demand
        if (isTemporaryOverloadError(err) && attempt === 0) {
          await sleep(1200);
          continue;
        }
        // Try next fallback model on 404, 503, or 429 quota/rate limit
        if (
          hasNext &&
          (isModelUnavailableError(err) ||
            isTemporaryOverloadError(err) ||
            isQuotaOrRateLimitError(err))
        ) {
          break;
        }
        throw err;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(fallbackMessage);
}

function buildFallbackList(preferred: string | undefined, defaults: string[]): string[] {
  const list: string[] = [];
  if (preferred && preferred.trim()) list.push(preferred.trim());
  for (const m of defaults) {
    if (!list.includes(m)) list.push(m);
  }
  return list;
}

function normalizeHex(val: string | undefined, fallback: string): string {
  if (!val) return fallback;
  const trimmed = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return (
      '#' +
      trimmed[1] +
      trimmed[1] +
      trimmed[2] +
      trimmed[2] +
      trimmed[3] +
      trimmed[3]
    ).toUpperCase();
  }
  return fallback;
}

function clampCoord(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

function parseJsonSafe(rawText: string): unknown {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    throw new Error('ไม่สามารถแปลงผลลัพธ์ JSON จาก Gemini ได้');
  }
}

function langLabel(lang: SourceLanguage): string {
  switch (lang) {
    case 'ja':
      return 'Japanese';
    case 'ko':
      return 'Korean';
    case 'zh':
      return 'Chinese';
    case 'en':
      return 'English';
    default:
      return 'Auto-detect (Japanese, Korean, Chinese, or English)';
  }
}

/**
 * Step 2A: Multimodal OCR + Bounding Box Detection using Gemini Structured JSON Output
 */
export async function detectPageTextBlocks(
  ai: GoogleGenAI,
  params: DetectRequestParams
): Promise<DetectResult> {
  const orderInstruction =
    params.readingDirection === 'rtl'
      ? 'Sort all detected blocks in authentic Japanese Manga reading order: Top panel to Bottom panel, and within each row/panel from RIGHT to LEFT.'
      : 'Sort all detected blocks in Manhwa / Western Comic reading order: Top to Bottom, and within each row/panel from LEFT to RIGHT.';

  const includeSfx = params.includeSfx !== false;
  const prompt = [
    'You are an expert manga/manhwa OCR and layout analysis engine.',
    includeSfx
      ? 'Detect EVERY visible text region on this comic page: dialogue bubbles, thought bubbles, shout/burst bubbles, narration boxes, and hand-drawn sound effects (SFX).'
      : 'Detect all dialogue, thought, shout/burst bubbles, narration boxes, and floating dialogue text on this comic page. SKIP stylized artistic sound effects (SFX/onomatopoeia) and background signage artwork.',
    `Source language hint: ${langLabel(params.sourceLanguage)}.`,
    orderInstruction,
    'Rules:',
    '1. box_2d MUST be [ymin, xmin, ymax, xmax] normalized strictly to integers between 0 and 1000 relative to the full image.',
    '2. Tightly enclose the text inside each bubble (or the full SFX graphic), do NOT combine separate bubbles into one box.',
    '3. Keep multi-line text inside the same bubble together in a single block.',
    '4. Transcribe originalText faithfully in the source language (remove ruby/furigana clutter if duplicated).',
    '5. Classify category accurately as one of: "dialogue", "thought", "shout", "narration", "sfx".',
    '6. Estimate textColor and bgColor as 6-digit hex strings (e.g. "#000000" and "#FFFFFF").',
    '7. Set isVertical to true if the original lettering runs vertically (common in Japanese manga), otherwise false.',
    '8. Set hasBubble to true if the text is enclosed inside a solid speech bubble, thought cloud, or narration box; set hasBubble to false if the text is floating directly over artwork, background, speed lines, gradients, or screentones.',
    '9. Set hasOutline to true if the text has a contrasting white or black outer stroke/halo around the letters (very common on floating manga text and SFX), otherwise false.',
    '10. Assign unique short string IDs such as "b1", "b2", "b3" in reading order.',
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      blocks: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING, description: 'Unique short block ID like b1, b2' },
            box_2d: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
              description: '[ymin, xmin, ymax, xmax] normalized 0-1000',
            },
            originalText: { type: Type.STRING, description: 'Extracted source text' },
            category: {
              type: Type.STRING,
              enum: ['dialogue', 'thought', 'shout', 'narration', 'sfx'],
            },
            textColor: { type: Type.STRING, description: 'Estimated hex color of the text' },
            bgColor: {
              type: Type.STRING,
              description: 'Estimated hex color of the bubble background behind the text',
            },
            isVertical: {
              type: Type.BOOLEAN,
              description: 'Whether the original text is laid out vertically',
            },
            hasBubble: {
              type: Type.BOOLEAN,
              description: 'true if enclosed inside a speech bubble or narration box; false if floating directly over artwork/screentone',
            },
            hasOutline: {
              type: Type.BOOLEAN,
              description: 'true if the letters have a contrasting white/black outer stroke or halo',
            },
          },
          required: [
            'id',
            'box_2d',
            'originalText',
            'category',
            'textColor',
            'bgColor',
            'isVertical',
            'hasBubble',
            'hasOutline',
          ],
        },
      },
    },
    required: ['blocks'],
  };

  const candidates =
    params.exactModel && params.model?.trim()
      ? [params.model.trim()]
      : buildFallbackList(params.model, TEXT_FALLBACK_CHAIN);

  return callWithModelFallback(
    candidates,
    async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            inlineData: {
              mimeType: params.mimeType || 'image/jpeg',
              data: params.imageBase64,
            },
          },
          { text: prompt },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.1,
        },
      });

      const rawText = response.text ?? '';
      if (!rawText.trim()) {
        throw new Error('Gemini ไม่ได้ส่งข้อความ JSON กลับมา');
      }

      const parsed = parseJsonSafe(rawText) as { blocks?: Partial<DetectedRawBlock>[] };
      const rawBlocks = Array.isArray(parsed?.blocks) ? parsed.blocks : [];

      const cleanedBlocks: DetectedRawBlock[] = rawBlocks
        .filter((b) => Array.isArray(b.box_2d) && b.box_2d.length === 4 && (b.originalText ?? '').trim().length > 0)
        .map((b, idx): DetectedRawBlock => {
          const [ry1, rx1, ry2, rx2] = b.box_2d as number[];
          const ymin = clampCoord(Math.min(ry1, ry2));
          const ymax = clampCoord(Math.max(ry1, ry2));
          const xmin = clampCoord(Math.min(rx1, rx2));
          const xmax = clampCoord(Math.max(rx1, rx2));
          const validCat: BlockCategory =
            b.category === 'thought' ||
            b.category === 'shout' ||
            b.category === 'narration' ||
            b.category === 'sfx'
              ? b.category
              : 'dialogue';
          return {
            id: typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `b${idx + 1}`,
            box_2d: [ymin, xmin, Math.max(ymin + 12, ymax), Math.max(xmin + 12, xmax)],
            originalText: String(b.originalText).trim(),
            category: validCat,
            textColor: normalizeHex(b.textColor, validCat === 'sfx' ? '#FFFFFF' : '#111111'),
            bgColor: normalizeHex(b.bgColor, '#FFFFFF'),
            isVertical: Boolean(b.isVertical),
            hasBubble: typeof b.hasBubble === 'boolean' ? b.hasBubble : validCat !== 'sfx',
            hasOutline: typeof b.hasOutline === 'boolean' ? b.hasOutline : validCat === 'sfx',
          };
        })
        .filter((b) => includeSfx || b.category !== 'sfx');

      return { blocks: cleanedBlocks, usedModel: model };
    },
    'เกิดข้อผิดพลาดในการตรวจจับข้อความ'
  );
}

/**
 * 1-Pass Multimodal OCR + Context-Aware Thai Translation:
 * Extracts bounding boxes, metadata (hasBubble/hasOutline), natural Thai translations,
 * and updated rollingSummary in a SINGLE API request (cuts quota consumption by 50%).
 */
export async function detectAndTranslatePage(
  ai: GoogleGenAI,
  params: DetectAndTranslateParams
): Promise<DetectAndTranslateResult> {
  const orderInstruction =
    params.readingDirection === 'rtl'
      ? 'Sort all detected blocks in authentic Japanese Manga reading order: Top panel to Bottom panel, and within each row/panel from RIGHT to LEFT.'
      : 'Sort all detected blocks in Manhwa / Western Comic reading order: Top to Bottom, and within each row/panel from LEFT to RIGHT.';

  const presetObj = TONE_PRESETS.find((t) => t.id === params.tonePreset) ?? TONE_PRESETS[0];
  const includeSfx = params.includeSfx !== false;

  const glossaryLines = params.glossary
    .filter((g) => g.source.trim() && g.target.trim())
    .map((g) => `- "${g.source.trim()}" => "${g.target.trim()}"${g.note ? ` (${g.note})` : ''}`);

  const prompt = [
    'You are an expert manga/manhwa OCR, layout analysis, and Thai comic localization engine.',
    includeSfx
      ? 'In a SINGLE pass, detect EVERY visible text region on this comic page (dialogue bubbles, thought clouds, shouts, narration boxes, floating dialogue, and SFX), extract originalText, AND translate each block directly into natural, idiomatic, concise Thai.'
      : 'In a SINGLE pass, detect all dialogue, thought, shout/burst bubbles, narration boxes, and floating dialogue text on this comic page (SKIP artistic SFX/onomatopoeia and background signage), extract originalText, AND translate each block directly into natural, idiomatic, concise Thai.',
    `Source language hint: ${langLabel(params.sourceLanguage)}.`,
    orderInstruction,
    `Genre & Tone Preset: ${presetObj.label}`,
    `Style Guideline: ${presetObj.instruction}`,
    glossaryLines.length > 0
      ? `MANDATORY GLOSSARY (MUST follow strictly everywhere):\n${glossaryLines.join('\n')}`
      : 'No mandatory glossary entries provided.',
    params.rollingSummary?.trim()
      ? `ROLLING STORY CONTEXT FROM PREVIOUS PAGES (preserve pronouns, voice, continuity):\n${params.rollingSummary.trim()}`
      : 'This is the beginning of the chapter.',
    'Rules:',
    '1. box_2d MUST be [ymin, xmin, ymax, xmax] normalized strictly to integers between 0 and 1000 relative to the full image.',
    '2. Tightly enclose the text inside each bubble/region; do NOT merge separate bubbles.',
    '3. Keep multi-line text inside the same bubble together in one block.',
    '4. Transcribe originalText faithfully in the source language (remove duplicate ruby/furigana).',
    '5. Translate into concise, natural Thai suited for comic speech bubbles. For SFX blocks, use expressive Thai sound effects (e.g. ครืนนน!, ปัง!, วูบบ!).',
    '6. Classify category accurately as one of: "dialogue", "thought", "shout", "narration", "sfx".',
    '7. Estimate textColor and bgColor as 6-digit hex strings (e.g. "#000000", "#FFFFFF").',
    '8. Set isVertical accurately.',
    '9. Set hasBubble to true if enclosed inside a solid speech/thought/narration box, false if floating directly over artwork/screentone.',
    '10. Set hasOutline to true if letters have a contrasting white/black outer stroke/halo, otherwise false.',
    '11. Update rollingSummary with a concise 2-4 sentence Thai summary of key characters, pronouns, tone, and plot progress for the next page.',
    '12. Assign unique short string IDs "b1", "b2", "b3" in reading order.',
  ].join('\n\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      rollingSummary: {
        type: Type.STRING,
        description: 'Concise Thai story context & pronoun summary for the next page.',
      },
      blocks: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            box_2d: {
              type: Type.ARRAY,
              items: { type: Type.NUMBER },
              description: '[ymin, xmin, ymax, xmax] normalized 0-1000',
            },
            originalText: { type: Type.STRING },
            translatedText: { type: Type.STRING, description: 'Natural concise Thai translation' },
            category: {
              type: Type.STRING,
              enum: ['dialogue', 'thought', 'shout', 'narration', 'sfx'],
            },
            textColor: { type: Type.STRING },
            bgColor: { type: Type.STRING },
            isVertical: { type: Type.BOOLEAN },
            hasBubble: { type: Type.BOOLEAN },
            hasOutline: { type: Type.BOOLEAN },
          },
          required: [
            'id',
            'box_2d',
            'originalText',
            'translatedText',
            'category',
            'textColor',
            'bgColor',
            'isVertical',
            'hasBubble',
            'hasOutline',
          ],
        },
      },
    },
    required: ['rollingSummary', 'blocks'],
  };

  const candidates =
    params.exactModel && params.model?.trim()
      ? [params.model.trim()]
      : buildFallbackList(params.model, TEXT_FALLBACK_CHAIN);

  return callWithModelFallback(
    candidates,
    async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            inlineData: {
              mimeType: params.mimeType || 'image/jpeg',
              data: params.imageBase64,
            },
          },
          { text: prompt },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.25,
        },
      });

      const rawText = response.text ?? '';
      if (!rawText.trim()) {
        throw new Error('Gemini ไม่ได้ส่งข้อความ JSON กลับมา');
      }

      const parsed = parseJsonSafe(rawText) as {
        rollingSummary?: string;
        blocks?: (Partial<DetectedRawBlock> & { translatedText?: string })[];
      };
      const rawBlocks = Array.isArray(parsed?.blocks) ? parsed.blocks : [];

      const cleanedBlocks = rawBlocks
        .filter((b) => Array.isArray(b.box_2d) && b.box_2d.length === 4 && (b.originalText ?? '').trim().length > 0)
        .map((b, idx): DetectedRawBlock & { translatedText: string } => {
          const [ry1, rx1, ry2, rx2] = b.box_2d as number[];
          const ymin = clampCoord(Math.min(ry1, ry2));
          const ymax = clampCoord(Math.max(ry1, ry2));
          const xmin = clampCoord(Math.min(rx1, rx2));
          const xmax = clampCoord(Math.max(rx1, rx2));
          const validCat: BlockCategory =
            b.category === 'thought' ||
            b.category === 'shout' ||
            b.category === 'narration' ||
            b.category === 'sfx'
              ? b.category
              : 'dialogue';
          return {
            id: typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `b${idx + 1}`,
            box_2d: [ymin, xmin, Math.max(ymin + 12, ymax), Math.max(xmin + 12, xmax)],
            originalText: String(b.originalText).trim(),
            translatedText: String(b.translatedText ?? '').trim(),
            category: validCat,
            textColor: normalizeHex(b.textColor, validCat === 'sfx' ? '#FFFFFF' : '#111111'),
            bgColor: normalizeHex(b.bgColor, '#FFFFFF'),
            isVertical: Boolean(b.isVertical),
            hasBubble: typeof b.hasBubble === 'boolean' ? b.hasBubble : validCat !== 'sfx',
            hasOutline: typeof b.hasOutline === 'boolean' ? b.hasOutline : validCat === 'sfx',
          };
        })
        .filter((b) => includeSfx || b.category !== 'sfx');

      return {
        blocks: cleanedBlocks,
        rollingSummary: String(parsed?.rollingSummary ?? ''),
        usedModel: model,
      };
    },
    'เกิดข้อผิดพลาดในการดึงข้อความและแปลภาษาไทย'
  );
}

/**
 * Step 2B: AI Image Cleaning / Inpainting via Gemini Nano Banana native image editing
 */
export async function cleanPageWithAI(
  ai: GoogleGenAI,
  params: CleanRequestParams
): Promise<CleanResult> {
  const candidates =
    params.exactModel && params.model?.trim()
      ? [params.model.trim()]
      : buildFallbackList(params.model, IMAGE_FALLBACK_CHAIN);

  return callWithModelFallback(
    candidates,
    async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            inlineData: {
              mimeType: params.mimeType || 'image/jpeg',
              data: params.imageBase64,
            },
          },
          {
            text: params.customPrompt?.trim() || getCleaningPrompt(params.cleaningScope ?? 'all'),
          },
        ],
        config: {
          responseModalities: [Modality.IMAGE, Modality.TEXT],
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        const inline = part.inlineData;
        if (inline?.data && inline?.mimeType && inline.mimeType.startsWith('image/')) {
          return {
            imageDataUrl: `data:${inline.mimeType};base64,${inline.data}`,
            mimeType: inline.mimeType,
            usedModel: model,
          };
        }
      }

      throw new Error(`โมเดล ${model} ไม่ได้ส่งรูปภาพที่คลีนแล้วกลับมา`);
    },
    'เกิดข้อผิดพลาดในการคลีนภาพด้วย AI'
  );
}

/**
 * Step 3: Context-Aware Batch Translation with rolling story summary & strict glossary
 */
export async function translatePagesBatch(
  ai: GoogleGenAI,
  params: TranslateBatchParams
): Promise<TranslateBatchResult> {
  const presetObj = TONE_PRESETS.find((t) => t.id === params.tonePreset) ?? TONE_PRESETS[0];

  const glossaryLines = params.glossary
    .filter((g) => g.source.trim() && g.target.trim())
    .map((g) => `- "${g.source.trim()}" => "${g.target.trim()}"${g.note ? ` (${g.note})` : ''}`);

  const payloadForPrompt = params.pages.map((p) => ({
    pageId: p.pageId,
    pageName: p.pageName,
    blocks: p.blocks.map((b) => ({
      blockId: b.id,
      category: b.category,
      originalText: b.originalText,
    })),
  }));

  const prompt = [
    'You are an elite professional Thai manga & manhwa localization translator.',
    'Translate EVERY extracted text block across these consecutive pages together so dialogue continuity, character voice, pronouns, humor, and plot context stay 100% consistent.',
    `Source language: ${langLabel(params.sourceLanguage)}.`,
    `Genre & Tone Preset: ${presetObj.label}`,
    `Style Guideline: ${presetObj.instruction}`,
    glossaryLines.length > 0
      ? `MANDATORY GLOSSARY (MUST follow strictly everywhere):\n${glossaryLines.join('\n')}`
      : 'No mandatory glossary entries provided.',
    params.rollingSummary?.trim()
      ? `ROLLING STORY CONTEXT FROM PREVIOUS PAGES:\n${params.rollingSummary.trim()}`
      : 'This is the beginning of the chapter.',
    'Translation Rules:',
    '1. Return natural, idiomatic, concise Thai tailored to fit comfortably inside comic speech bubbles.',
    '2. For SFX blocks, translate into expressive Thai comic sound effects (e.g. ครืนนน!, ปัง!, วูบบ!, ตึกตัก!).',
    '3. Do NOT drop, merge, or invent any blockId or pageId. Every input block must have a corresponding Thai translation.',
    '4. Update rollingSummary with a concise 2-4 sentence Thai summary of key characters, pronouns established, tone, and plot progress for the next batch.',
    '5. Input pages JSON:',
    JSON.stringify(payloadForPrompt, null, 2),
  ].join('\n\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      rollingSummary: {
        type: Type.STRING,
        description: 'Concise Thai summary of plot context, character relationships, and pronoun usage for subsequent pages.',
      },
      pages: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            pageId: { type: Type.STRING },
            translations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  blockId: { type: Type.STRING },
                  translatedText: { type: Type.STRING },
                },
                required: ['blockId', 'translatedText'],
              },
            },
          },
          required: ['pageId', 'translations'],
        },
      },
    },
    required: ['rollingSummary', 'pages'],
  };

  const candidates =
    params.exactModel && params.model?.trim()
      ? [params.model.trim()]
      : buildFallbackList(params.model, TEXT_FALLBACK_CHAIN);

  return callWithModelFallback(
    candidates,
    async (model) => {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.4,
        },
      });

      const rawText = response.text ?? '';
      if (!rawText.trim()) {
        throw new Error('Gemini ไม่ได้ส่งคำแปลกลับมา');
      }

      const parsed = parseJsonSafe(rawText) as {
        rollingSummary?: string;
        pages?: { pageId: string; translations: { blockId: string; translatedText: string }[] }[];
      };

      return {
        rollingSummary: String(parsed?.rollingSummary ?? ''),
        pages: Array.isArray(parsed?.pages) ? parsed.pages : [],
        usedModel: model,
      };
    },
    'เกิดข้อผิดพลาดในการแปลภาษาไทย'
  );
}
