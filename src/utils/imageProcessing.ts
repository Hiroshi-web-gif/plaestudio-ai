import JSZip from 'jszip';
import type { CleaningScope, HealingBrushMode, MangaPage, TextBlock } from '../types/studio';
import {
  applyHealingBrushOnCanvas,
  classifyFloatingBlock,
  cleanFloatingBlockOnCanvas,
} from './floatingTextInpaint';
import { renderPdfFileToEntries } from './pdfImport';

const SUPPORTED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const ZIP_SUPPORTED_EXTENSIONS = /\.(jpe?g|png|webp|pdf)$/i;
const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function naturalSortByName<T extends { name: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => naturalCollator.compare(a.name, b.name));
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src) && typeof window !== 'undefined') {
      try {
        if (new URL(src).origin !== window.location.origin) {
          img.crossOrigin = 'anonymous';
        }
      } catch {
        // leave crossOrigin unset
      }
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`ไม่สามารถโหลดรูปภาพได้: ${src.slice(0, 60)}`));
    img.src = src;
  });
}

export function dataUrlToBase64AndMime(dataUrl: string): {
  base64: string;
  mimeType: string;
} {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { base64: dataUrl, mimeType: 'image/jpeg' };
  }
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Downscales very large images (longest edge > 1600px) for fast & cost-efficient Gemini API calls
 * while keeping full-resolution originalUrl for rendering & final export.
 */
export function createApiImagePayload(
  source: HTMLImageElement | HTMLCanvasElement,
  maxEdge = 1600,
  quality = 0.9
): string {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const longest = Math.max(srcW, srcH);

  let targetW = srcW;
  let targetH = srcH;
  if (longest > maxEdge) {
    const scale = maxEdge / longest;
    targetW = Math.max(1, Math.round(srcW * scale));
    targetH = Math.max(1, Math.round(srcH * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', quality);
}

export function isTallWebtoon(width: number, height: number): boolean {
  if (width <= 0) return false;
  return height / width > 2.5 || height > 4000;
}

/**
 * Scans a horizontal band around `targetY` to locate the lowest-variance row (panel gutter),
 * avoiding slicing through dialogue bubbles or faces whenever possible.
 */
function findQuietHorizontalCut(
  canvas: HTMLCanvasElement,
  targetY: number,
  searchRadius: number,
  minCutY: number,
  maxCutY: number
): number {
  const startY = Math.max(minCutY, Math.floor(targetY - searchRadius));
  const endY = Math.min(maxCutY, Math.floor(targetY + searchRadius));
  if (endY <= startY) return Math.round(targetY);

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return Math.round(targetY);

  const sampleW = canvas.width;
  const bandH = endY - startY;
  const imgData = ctx.getImageData(0, startY, sampleW, bandH).data;
  const stride = Math.max(1, Math.floor(sampleW / 200));

  let bestY = Math.round(targetY);
  let bestScore = Infinity;

  for (let row = 0; row < bandH; row += 2) {
    const rowOffset = row * sampleW * 4;
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    let edgePenalty = 0;
    let prevLum = -1;

    for (let x = 0; x < sampleW; x += stride) {
      const i = rowOffset + x * 4;
      const lum = 0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2];
      sum += lum;
      sumSq += lum * lum;
      if (prevLum >= 0) {
        edgePenalty += Math.abs(lum - prevLum);
      }
      prevLum = lum;
      count++;
    }

    const mean = sum / Math.max(1, count);
    const variance = sumSq / Math.max(1, count) - mean * mean;
    // Slight preference to stay closer to targetY when rows are equally flat
    const distBias = Math.abs(startY + row - targetY) * 0.04;
    const score = variance + (edgePenalty / Math.max(1, count)) * 1.5 + distBias;

    if (score < bestScore) {
      bestScore = score;
      bestY = startY + row;
    }
  }

  return bestY;
}

export interface SliceResult {
  name: string;
  width: number;
  height: number;
  originalUrl: string;
  apiImageDataUrl: string;
  sliceIndex: number;
  sliceTotal: number;
}

/**
 * Slices a tall vertical manhwa/webtoon image into clean chunks (~1400px default)
 * while maintaining full original horizontal resolution.
 */
export function sliceTallCanvas(
  sourceCanvas: HTMLCanvasElement,
  baseName: string,
  chunkHeight = 1400
): SliceResult[] {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const safeChunk = Math.max(800, Math.min(2800, Math.round(chunkHeight)));

  const cutYs: number[] = [0];
  let cursor = 0;

  while (cursor + safeChunk * 1.25 < height) {
    const ideal = cursor + safeChunk;
    const minCut = cursor + Math.round(safeChunk * 0.65);
    const maxCut = Math.min(height - 300, cursor + Math.round(safeChunk * 1.25));
    const cutY = findQuietHorizontalCut(sourceCanvas, ideal, 180, minCut, maxCut);
    cutYs.push(cutY);
    cursor = cutY;
  }
  cutYs.push(height);

  const total = cutYs.length - 1;
  const stem = baseName.replace(/\.[^.]+$/, '');
  const results: SliceResult[] = [];

  for (let i = 0; i < total; i++) {
    const y0 = cutYs[i];
    const y1 = cutYs[i + 1];
    const sliceH = Math.max(1, y1 - y0);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = sliceH;
    const ctx = out.getContext('2d');
    if (!ctx) continue;
    ctx.drawImage(sourceCanvas, 0, y0, width, sliceH, 0, 0, width, sliceH);

    results.push({
      name: `${stem}_part${String(i + 1).padStart(2, '0')}.png`,
      width,
      height: sliceH,
      originalUrl: out.toDataURL('image/png'),
      apiImageDataUrl: createApiImagePayload(out, 1600, 0.9),
      sliceIndex: i + 1,
      sliceTotal: total,
    });
  }

  return results;
}

export async function sliceExistingPage(
  page: MangaPage,
  chunkHeight = 1400
): Promise<MangaPage[]> {
  const img = await loadImageElement(page.originalUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [page];
  ctx.drawImage(img, 0, 0);

  const slices = sliceTallCanvas(canvas, page.sourceFileName, chunkHeight);
  return slices.map((s, idx) => ({
    id: `${crypto.randomUUID()}-${idx}`,
    name: s.name,
    sourceFileName: page.sourceFileName,
    sliceIndex: s.sliceIndex,
    sliceTotal: s.sliceTotal,
    width: s.width,
    height: s.height,
    originalUrl: s.originalUrl,
    apiImageDataUrl: s.apiImageDataUrl,
    blocks: [],
    status: 'idle',
    hasDetected: false,
    hasCleaned: false,
    hasTranslated: false,
    isTallOriginal: false,
  }));
}

interface RawUploadedEntry {
  name: string;
  blob: Blob;
}

async function fileToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ภาพได้'));
    reader.readAsDataURL(blob);
  });
}

export interface IngestOptions {
  autoSliceEnabled: boolean;
  sliceHeight: number;
  onProgress?: (label: string) => void;
}

export async function ingestFilesAndZips(
  files: FileList | File[],
  options: IngestOptions
): Promise<{ pages: MangaPage[]; slicedCount: number; zipCount: number; pdfCount: number }> {
  const fileArr = Array.from(files);
  const entries: RawUploadedEntry[] = [];
  let zipCount = 0;
  let pdfCount = 0;

  for (const file of fileArr) {
    if (/\.zip$/i.test(file.name)) {
      zipCount++;
      options.onProgress?.(`กำลังแตกไฟล์ ${file.name}...`);
      const zip = await JSZip.loadAsync(file);
      const innerNames = Object.keys(zip.files).filter((path) => {
        const entry = zip.files[path];
        if (entry.dir) return false;
        if (path.includes('__MACOSX/') || path.split('/').pop()?.startsWith('._')) {
          return false;
        }
        return ZIP_SUPPORTED_EXTENSIONS.test(path);
      });

      const sortedInner = innerNames.sort((a, b) => naturalCollator.compare(a, b));
      for (const path of sortedInner) {
        const blob = await zip.files[path].async('blob');
        const cleanName = path.split('/').pop() || path;
        if (/\.pdf$/i.test(cleanName)) {
          pdfCount++;
          const pdfPages = await renderPdfFileToEntries(
            new Blob([blob], { type: 'application/pdf' }),
            cleanName,
            options.onProgress
          );
          entries.push(...pdfPages);
        } else {
          const ext = path.split('.').pop()?.toLowerCase() ?? 'jpg';
          const mime =
            ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
          entries.push({ name: cleanName, blob: new Blob([blob], { type: mime }) });
        }
      }
    } else if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      pdfCount++;
      const pdfPages = await renderPdfFileToEntries(file, file.name, options.onProgress);
      entries.push(...pdfPages);
    } else if (SUPPORTED_EXTENSIONS.test(file.name) || file.type.startsWith('image/')) {
      entries.push({ name: file.name, blob: file });
    }
  }

  const sortedEntries = naturalSortByName(entries);
  const resultPages: MangaPage[] = [];
  let slicedCount = 0;

  for (let i = 0; i < sortedEntries.length; i++) {
    const entry = sortedEntries[i];
    options.onProgress?.(`กำลังเตรียมภาพ ${i + 1}/${sortedEntries.length}: ${entry.name}`);

    const dataUrl = await fileToDataUrl(entry.blob);
    const img = await loadImageElement(dataUrl);
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const tall = isTallWebtoon(w, h);

    if (tall && options.autoSliceEnabled) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const slices = sliceTallCanvas(canvas, entry.name, options.sliceHeight);
        if (slices.length > 1) {
          slicedCount++;
          for (const s of slices) {
            resultPages.push({
              id: crypto.randomUUID(),
              name: s.name,
              sourceFileName: entry.name,
              sliceIndex: s.sliceIndex,
              sliceTotal: s.sliceTotal,
              width: s.width,
              height: s.height,
              originalUrl: s.originalUrl,
              apiImageDataUrl: s.apiImageDataUrl,
              blocks: [],
              status: 'idle',
              hasDetected: false,
              hasCleaned: false,
              hasTranslated: false,
              isTallOriginal: false,
            });
          }
          continue;
        }
      }
    }

    resultPages.push({
      id: crypto.randomUUID(),
      name: entry.name,
      sourceFileName: entry.name,
      width: w,
      height: h,
      originalUrl: dataUrl,
      apiImageDataUrl: createApiImagePayload(img, 1600, 0.9),
      blocks: [],
      status: 'idle',
      hasDetected: false,
      hasCleaned: false,
      hasTranslated: false,
      isTallOriginal: tall,
    });
  }

  return { pages: resultPages, slicedCount, zipCount, pdfCount };
}

/**
 * Samples dominant background color around a bounding box perimeter so Fast Local Clean
 * fills white or dark bubbles cleanly without picking up ink outlines or text pixels.
 */
function sampleBubbleBgColor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  imgW: number,
  imgH: number,
  fallbackHex: string
): string {
  try {
    const pad = Math.max(2, Math.min(8, Math.round(Math.min(w, h) * 0.06)));
    const sx = Math.max(0, Math.floor(x - pad));
    const sy = Math.max(0, Math.floor(y - pad));
    const ex = Math.min(imgW - 1, Math.ceil(x + w + pad));
    const ey = Math.min(imgH - 1, Math.ceil(y + h + pad));
    const sw = Math.max(1, ex - sx);
    const sh = Math.max(1, ey - sy);
    const data = ctx.getImageData(sx, sy, sw, sh).data;

    const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();

    const record = (px: number, py: number) => {
      const idx = (py * sw + px) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const key = `${Math.round(r / 16)}-${Math.round(g / 16)}-${Math.round(b / 16)}`;
      const existing = buckets.get(key);
      if (existing) {
        existing.r += r;
        existing.g += g;
        existing.b += b;
        existing.count += 1;
      } else {
        buckets.set(key, { r, g, b, count: 1 });
      }
    };

    const stepX = Math.max(1, Math.floor(sw / 24));
    const stepY = Math.max(1, Math.floor(sh / 24));
    for (let px = 0; px < sw; px += stepX) {
      record(px, 0);
      record(px, sh - 1);
    }
    for (let py = 0; py < sh; py += stepY) {
      record(0, py);
      record(sw - 1, py);
    }

    let best: { r: number; g: number; b: number; count: number } | null = null;
    for (const bucket of buckets.values()) {
      if (!best || bucket.count > best.count) {
        best = bucket;
      }
    }

    if (!best) return fallbackHex;
    const r = Math.round(best.r / best.count);
    const g = Math.round(best.g / best.count);
    const b = Math.round(best.b / best.count);
    return `rgb(${r}, ${g}, ${b})`;
  } catch {
    return fallbackHex;
  }
}

export interface LocalCleanCallbacks {
  onBlockProgress?: (current: number, total: number, isFloating: boolean) => void;
  onClassify?: (blockId: string, hasBubble: boolean, hasOutline: boolean) => void;
}

function paintBubblePatch(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  w: number,
  h: number,
  color: string,
  category: TextBlock['category']
): void {
  const padX = Math.max(4, Math.min(12, bw * 0.06));
  const padY = Math.max(4, Math.min(12, bh * 0.06));
  const rx = Math.max(0, bx - padX);
  const ry = Math.max(0, by - padY);
  const rw = Math.min(w - rx, bw + padX * 2);
  const rh = Math.min(h - ry, bh + padY * 2);
  const radius =
    Math.min(rw, rh) * (category === 'dialogue' || category === 'thought' ? 0.35 : 0.16);

  // Subtle feathered outer blend
  ctx.save();
  ctx.filter = 'blur(3.5px)';
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(rx, ry, rw, rh, radius);
  ctx.fill();
  ctx.restore();

  // Solid crisp core so original letters are completely obscured
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(
    rx + 2,
    ry + 2,
    Math.max(2, rw - 4),
    Math.max(2, rh - 4),
    Math.max(2, radius - 2)
  );
  ctx.fill();
  ctx.restore();
}

/**
 * Zero-cost 100% local client-side cleaner:
 * - Speech bubbles (hasBubble === true): fast sampled local background + soft feathering.
 * - Floating text over artwork/screentones (hasBubble === false): tight glyph + halo
 *   segmentation and priority-guided exemplar patch inpainting (Criminisi-lite).
 * Yields between blocks so the UI remains responsive.
 */
export async function cleanPageLocally(
  originalUrl: string,
  blocks: TextBlock[],
  cleaningScope: CleaningScope = 'all',
  callbacks?: LocalCleanCallbacks
): Promise<string> {
  const img = await loadImageElement(originalUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return originalUrl;

  ctx.drawImage(img, 0, 0, w, h);

  const targetBlocks =
    cleaningScope === 'keep_sfx' ? blocks.filter((b) => b.category !== 'sfx') : blocks;

  // Classify & sample bubble colors before modifying pixels
  const prepared = targetBlocks.map((block) => {
    const [ymin, xmin, ymax, xmax] = block.box_2d;
    const bx = (xmin / 1000) * w;
    const by = (ymin / 1000) * h;
    const bw = Math.max(12, ((xmax - xmin) / 1000) * w);
    const bh = Math.max(12, ((ymax - ymin) / 1000) * h);

    let hasBubble = block.hasBubble;
    let hasOutline = block.hasOutline;

    if (typeof hasBubble !== 'boolean') {
      const cls = classifyFloatingBlock(ctx, { x: bx, y: by, width: bw, height: bh }, w, h);
      hasBubble = block.category === 'sfx' ? false : cls.hasBubble;
      hasOutline = typeof hasOutline === 'boolean' ? hasOutline : cls.hasOutline;
      callbacks?.onClassify?.(block.id, hasBubble, hasOutline);
    }

    const color = hasBubble
      ? sampleBubbleBgColor(ctx, bx, by, bw, bh, w, h, block.bgColor || '#FFFFFF')
      : block.bgColor || '#FFFFFF';

    return { block, bx, by, bw, bh, color, hasBubble, hasOutline: Boolean(hasOutline) };
  });

  // Process each block with a non-blocking yield between blocks
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    const isFloating = !item.hasBubble;
    callbacks?.onBlockProgress?.(i + 1, prepared.length, isFloating);

    if (isFloating) {
      cleanFloatingBlockOnCanvas(
        ctx,
        {
          box_2d: item.block.box_2d,
          textColor: item.block.textColor,
          hasOutline: item.hasOutline,
          haloExpand: item.block.haloExpand,
        },
        w,
        h,
        'patch'
      );
    } else {
      paintBubblePatch(
        ctx,
        item.bx,
        item.by,
        item.bw,
        item.bh,
        w,
        h,
        item.color,
        item.block.category
      );
    }

    // Yield to browser event loop between blocks so UI stays smooth
    if (i < prepared.length - 1) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return canvas.toDataURL('image/png');
}

/**
 * Re-cleans ONLY a single block from original source pixels onto the current cleaned image,
 * allowing instant fine-tuning of floating text (Patch vs Diffusion & Halo Expand 0-6px).
 */
export async function recleanSingleBlockLocally(
  originalUrl: string,
  currentCleanedUrl: string | undefined,
  block: TextBlock,
  modeOverride?: 'patch' | 'diffusion'
): Promise<string> {
  const [origImg, baseImg] = await Promise.all([
    loadImageElement(originalUrl),
    currentCleanedUrl ? loadImageElement(currentCleanedUrl) : Promise.resolve(null),
  ]);
  const w = origImg.naturalWidth;
  const h = origImg.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return currentCleanedUrl || originalUrl;

  // Draw existing cleaned page as base (or original if not yet cleaned)
  ctx.drawImage(baseImg ?? origImg, 0, 0, w, h);

  const [ymin, xmin, ymax, xmax] = block.box_2d;
  const bx = (xmin / 1000) * w;
  const by = (ymin / 1000) * h;
  const bw = Math.max(12, ((xmax - xmin) / 1000) * w);
  const bh = Math.max(12, ((ymax - ymin) / 1000) * h);

  // Restore original pixels inside the block's immediate box so re-cleaning starts fresh
  const padRestore = 8;
  const rx = Math.max(0, Math.floor(bx - padRestore));
  const ry = Math.max(0, Math.floor(by - padRestore));
  const rw = Math.min(w - rx, Math.ceil(bw + padRestore * 2));
  const rh = Math.min(h - ry, Math.ceil(bh + padRestore * 2));
  ctx.drawImage(origImg, rx, ry, rw, rh, rx, ry, rw, rh);

  const isFloating = block.hasBubble === false;
  const effectiveMode = modeOverride ?? (isFloating ? 'patch' : 'diffusion');

  if (isFloating || effectiveMode === 'patch') {
    cleanFloatingBlockOnCanvas(
      ctx,
      {
        box_2d: block.box_2d,
        textColor: block.textColor,
        hasOutline: block.hasOutline,
        haloExpand: block.haloExpand,
      },
      w,
      h,
      effectiveMode
    );
  } else {
    const color = sampleBubbleBgColor(ctx, bx, by, bw, bh, w, h, block.bgColor || '#FFFFFF');
    paintBubblePatch(ctx, bx, by, bw, bh, w, h, color, block.category);
  }

  return canvas.toDataURL('image/png');
}

/**
 * Applies a manual Magic Healing Brush stroke in Diffusion or Content-Aware Patch mode.
 */
export async function applyHealingBrushStroke(
  baseImageUrl: string,
  points: { x: number; y: number }[],
  brushSize: number,
  mode: HealingBrushMode
): Promise<string> {
  const img = await loadImageElement(baseImageUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return baseImageUrl;

  ctx.drawImage(img, 0, 0, w, h);
  applyHealingBrushOnCanvas(ctx, points, brushSize, mode, w, h);
  return canvas.toDataURL('image/png');
}
