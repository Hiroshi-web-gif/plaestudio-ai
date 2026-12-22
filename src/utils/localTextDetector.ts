import type { DetectedRawBlock, ReadingDirection } from '../types/studio';
import { classifyFloatingBlock } from './floatingTextInpaint';
import { loadImageElement } from './imageProcessing';

const ANALYSIS_MAX_EDGE = 720;

/**
 * 100% Local Zero-API Speech Bubble / Text Region Detector Fallback.
 * Detects enclosed high-luminance white speech bubble interiors bounded by dark ink
 * outlines and containing dark interior text strokes. Used automatically when no API key
 * is configured or when 100% of daily Gemini quotas are exhausted, so users can always
 * clean and typeset pages without ever hitting a quota wall.
 */
export async function detectTextRegionsLocally(
  imageUrl: string,
  readingDirection: ReadingDirection,
  includeSfx = true
): Promise<DetectedRawBlock[]> {
  const img = await loadImageElement(imageUrl);
  const origW = img.naturalWidth;
  const origH = img.naturalHeight;
  if (origW <= 0 || origH <= 0) return [];

  const scale = Math.min(1, ANALYSIS_MAX_EDGE / Math.max(origW, origH));
  const w = Math.max(64, Math.round(origW * scale));
  const h = Math.max(64, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const total = w * h;
  const isBright = new Uint8Array(total);
  const isDark = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    const sat = maxC - minC;

    if (lum >= 225 && sat < 30) {
      isBright[i] = 1;
    } else if (lum <= 95) {
      isDark[i] = 1;
    }
  }

  // Dilate dark ink by 1px slightly to close hairline cracks in bubble outlines?
  // Instead, track connected components of bright pixels that do NOT touch image borders
  // and contain a healthy density of enclosed dark text pixels inside their bounding box.
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const minArea = Math.max(250, Math.round(total * 0.003));
  const maxArea = Math.round(total * 0.22);

  interface Rect {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    brightCount: number;
  }
  const candidates: Rect[] = [];

  for (let y = 2; y < h - 2; y += 2) {
    for (let x = 2; x < w - 2; x += 2) {
      const start = y * w + x;
      if (!isBright[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let brightCount = 0;
      let touchesEdge = false;

      while (head < tail) {
        const cur = queue[head++];
        brightCount++;
        const cx = cur % w;
        const cy = (cur - cx) / w;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cx <= 1 || cx >= w - 2 || cy <= 1 || cy >= h - 2) {
          touchesEdge = true;
        }

        if (cx > 0 && isBright[cur - 1] && !visited[cur - 1]) {
          visited[cur - 1] = 1;
          queue[tail++] = cur - 1;
        }
        if (cx < w - 1 && isBright[cur + 1] && !visited[cur + 1]) {
          visited[cur + 1] = 1;
          queue[tail++] = cur + 1;
        }
        if (cy > 0 && isBright[cur - w] && !visited[cur - w]) {
          visited[cur - w] = 1;
          queue[tail++] = cur - w;
        }
        if (cy < h - 1 && isBright[cur + w] && !visited[cur + w]) {
          visited[cur + w] = 1;
          queue[tail++] = cur + w;
        }
      }

      if (touchesEdge) continue;
      if (brightCount < minArea || brightCount > maxArea) continue;

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const aspect = bw / Math.max(1, bh);
      if (aspect < 0.22 || aspect > 4.2) continue;

      // Measure dark stroke density inside inner 80% of the candidate bounding box
      const ix0 = minX + Math.floor(bw * 0.12);
      const ix1 = maxX - Math.floor(bw * 0.12);
      const iy0 = minY + Math.floor(bh * 0.12);
      const iy1 = maxY - Math.floor(bh * 0.12);
      let innerTotal = 0;
      let innerDark = 0;
      for (let py = iy0; py <= iy1; py++) {
        const row = py * w;
        for (let px = ix0; px <= ix1; px++) {
          innerTotal++;
          if (isDark[row + px]) innerDark++;
        }
      }
      const darkDensity = innerTotal > 0 ? innerDark / innerTotal : 0;
      if (darkDensity < 0.03 || darkDensity > 0.55) continue;

      candidates.push({ x0: minX, y0: minY, x1: maxX, y1: maxY, brightCount });
    }
  }

  // Deduplicate nested/overlapping boxes (keep tighter bubble boxes)
  candidates.sort((a, b) => b.brightCount - a.brightCount);
  const kept: Rect[] = [];
  for (const r of candidates) {
    const rArea = Math.max(1, (r.x1 - r.x0) * (r.y1 - r.y0));
    const overlaps = kept.some((k) => {
      const ix0 = Math.max(r.x0, k.x0);
      const iy0 = Math.max(r.y0, k.y0);
      const ix1 = Math.min(r.x1, k.x1);
      const iy1 = Math.min(r.y1, k.y1);
      if (ix1 <= ix0 || iy1 <= iy0) return false;
      const inter = (ix1 - ix0) * (iy1 - iy0);
      return inter / rArea > 0.5;
    });
    if (!overlaps) kept.push(r);
  }

  // Sort in Manga (RTL top->bottom) or Manhwa (LTR top->bottom) reading order
  const rowBucket = Math.max(30, Math.round(h * 0.12));
  kept.sort((a, b) => {
    const ay = Math.floor(((a.y0 + a.y1) / 2) / rowBucket);
    const by = Math.floor(((b.y0 + b.y1) / 2) / rowBucket);
    if (ay !== by) return ay - by;
    const ax = (a.x0 + a.x1) / 2;
    const bx = (b.x0 + b.x1) / 2;
    return readingDirection === 'rtl' ? bx - ax : ax - bx;
  });

  // Prepare full-res canvas context only if needed to double-check floating status
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = origW;
  fullCanvas.height = origH;
  const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
  if (fullCtx) {
    fullCtx.drawImage(img, 0, 0, origW, origH);
  }

  const blocks: DetectedRawBlock[] = kept
    .map((r, idx): DetectedRawBlock => {
      const padX = Math.round((r.x1 - r.x0) * 0.08);
      const padY = Math.round((r.y1 - r.y0) * 0.08);
      const px0 = Math.max(0, r.x0 - padX);
      const py0 = Math.max(0, r.y0 - padY);
      const px1 = Math.min(w, r.x1 + padX);
      const py1 = Math.min(h, r.y1 + padY);

      const xmin = Math.max(0, Math.min(1000, Math.round((px0 / w) * 1000)));
      const ymin = Math.max(0, Math.min(1000, Math.round((py0 / h) * 1000)));
      const xmax = Math.max(xmin + 16, Math.min(1000, Math.round((px1 / w) * 1000)));
      const ymax = Math.max(ymin + 16, Math.min(1000, Math.round((py1 / h) * 1000)));

      let hasBubble = true;
      let hasOutline = false;
      if (fullCtx) {
        const cls = classifyFloatingBlock(
          fullCtx,
          {
            x: (xmin / 1000) * origW,
            y: (ymin / 1000) * origH,
            width: ((xmax - xmin) / 1000) * origW,
            height: ((ymax - ymin) / 1000) * origH,
          },
          origW,
          origH
        );
        hasBubble = cls.hasBubble;
        hasOutline = cls.hasOutline;
      }

      const isVertical = (ymax - ymin) > (xmax - xmin) * 1.15;
      return {
        id: `local_b${idx + 1}`,
        box_2d: [ymin, xmin, ymax, xmax],
        originalText: '[ข้อความในกรอบ — พิมพ์คำแปลหรือใส่ API Key]',
        category: 'dialogue',
        textColor: '#111111',
        bgColor: '#FFFFFF',
        isVertical,
        hasBubble,
        hasOutline,
      };
    })
    .filter((b) => includeSfx || b.category !== 'sfx')
    .slice(0, 28);

  return blocks;
}
