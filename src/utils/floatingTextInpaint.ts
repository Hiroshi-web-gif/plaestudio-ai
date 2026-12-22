import type { HealingBrushMode, TextBlock } from '../types/studio';

export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloatingClassification {
  hasBubble: boolean;
  hasOutline: boolean;
  perimeterStdDev: number;
  edgeRatio: number;
}

export interface GlyphMaskOptions {
  textColor?: string;
  hasOutline?: boolean;
  /** 0..6 px halo expansion around detected glyphs (default 3 when hasOutline, else 2) */
  haloExpand?: number;
}

export interface ExemplarInpaintOptions {
  /** Patch radius: 3 => 7x7, 4 => 9x9 (default 3) */
  patchRadius?: number;
  /** Max search radius in pixels around target patch (default 32) */
  searchRadius?: number;
  /** Strict non-blocking time budget per block in ms (default 140) */
  maxTimeMs?: number;
}

const ROI_MARGIN = 36;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function parseHexLuminance(hex?: string): number | null {
  if (!hex) return null;
  const clean = hex.trim().replace('#', '');
  if (clean.length !== 6) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return luma(r, g, b);
}

/**
 * Local Fallback Classifier:
 * Analyzes pixel luminance variance and edge density along the perimeter ring of box_2d.
 * High texture/edge variance indicates floating text over screentones/artwork (hasBubble = false);
 * uniform white/black bubble interiors have low variance (hasBubble = true).
 */
export function classifyFloatingBlock(
  ctx: CanvasRenderingContext2D,
  box: BoxRect,
  imgW: number,
  imgH: number
): FloatingClassification {
  const pad = 6;
  const sx = Math.max(0, Math.floor(box.x - pad));
  const sy = Math.max(0, Math.floor(box.y - pad));
  const ex = Math.min(imgW, Math.ceil(box.x + box.width + pad));
  const ey = Math.min(imgH, Math.ceil(box.y + box.height + pad));
  const rw = Math.max(1, ex - sx);
  const rh = Math.max(1, ey - sy);

  const imgData = ctx.getImageData(sx, sy, rw, rh);
  const { data } = imgData;

  const ringLumas: number[] = [];
  let edgeCount = 0;
  let totalDiffs = 0;

  const samplePoint = (x: number, y: number, prevLum: number | null): number => {
    const idx = (y * rw + x) * 4;
    const lum = luma(data[idx], data[idx + 1], data[idx + 2]);
    ringLumas.push(lum);
    if (prevLum !== null) {
      totalDiffs++;
      if (Math.abs(lum - prevLum) > 26) edgeCount++;
    }
    return lum;
  };

  // Sample 2 concentric perimeter rings (at 1px and 4px from crop border)
  for (const inset of [1, Math.min(4, Math.floor(Math.min(rw, rh) / 6))]) {
    let prev: number | null = null;
    for (let x = inset; x < rw - inset; x += 2) {
      prev = samplePoint(x, inset, prev);
    }
    prev = null;
    for (let x = inset; x < rw - inset; x += 2) {
      prev = samplePoint(x, Math.max(0, rh - 1 - inset), prev);
    }
    prev = null;
    for (let y = inset; y < rh - inset; y += 2) {
      prev = samplePoint(inset, y, prev);
    }
    prev = null;
    for (let y = inset; y < rh - inset; y += 2) {
      prev = samplePoint(Math.max(0, rw - 1 - inset), y, prev);
    }
  }

  if (ringLumas.length === 0) {
    return { hasBubble: true, hasOutline: false, perimeterStdDev: 0, edgeRatio: 0 };
  }

  let sum = 0;
  for (let i = 0; i < ringLumas.length; i++) sum += ringLumas[i];
  const mean = sum / ringLumas.length;

  let varSum = 0;
  for (let i = 0; i < ringLumas.length; i++) {
    const d = ringLumas[i] - mean;
    varSum += d * d;
  }
  const perimeterStdDev = Math.sqrt(varSum / ringLumas.length);
  const edgeRatio = totalDiffs > 0 ? edgeCount / totalDiffs : 0;

  // High texture variance or frequent screentone/lineart edges on perimeter => floating text
  const isFloating = perimeterStdDev > 28 || edgeRatio > 0.16;

  // Check if dark glyph cores inside the box have bright white halo neighbors (or vice versa)
  let darkCoreCount = 0;
  let darkWithWhiteHalo = 0;
  let lightCoreCount = 0;
  let lightWithDarkHalo = 0;
  const innerX0 = Math.min(rw - 1, pad);
  const innerY0 = Math.min(rh - 1, pad);
  const innerX1 = Math.max(innerX0 + 1, rw - pad);
  const innerY1 = Math.max(innerY0 + 1, rh - pad);

  for (let y = innerY0 + 2; y < innerY1 - 2; y += 3) {
    for (let x = innerX0 + 2; x < innerX1 - 2; x += 3) {
      const i = (y * rw + x) * 4;
      const cLum = luma(data[i], data[i + 1], data[i + 2]);
      if (cLum < 60) {
        darkCoreCount++;
        const rIdx = (y * rw + Math.min(rw - 1, x + 2)) * 4;
        const bIdx = (Math.min(rh - 1, y + 2) * rw + x) * 4;
        const n1 = luma(data[rIdx], data[rIdx + 1], data[rIdx + 2]);
        const n2 = luma(data[bIdx], data[bIdx + 1], data[bIdx + 2]);
        if (n1 > 215 || n2 > 215) darkWithWhiteHalo++;
      } else if (cLum > 220) {
        lightCoreCount++;
        const rIdx = (y * rw + Math.min(rw - 1, x + 2)) * 4;
        const bIdx = (Math.min(rh - 1, y + 2) * rw + x) * 4;
        const n1 = luma(data[rIdx], data[rIdx + 1], data[rIdx + 2]);
        const n2 = luma(data[bIdx], data[bIdx + 1], data[bIdx + 2]);
        if (n1 < 55 || n2 < 55) lightWithDarkHalo++;
      }
    }
  }

  const hasOutline =
    isFloating &&
    ((darkCoreCount >= 8 && darkWithWhiteHalo / darkCoreCount > 0.25) ||
      (lightCoreCount >= 8 && lightWithDarkHalo / lightCoreCount > 0.25));

  return {
    hasBubble: !isFloating,
    hasOutline,
    perimeterStdDev,
    edgeRatio,
  };
}

/**
 * Fast separable box blur on a single-channel Float32Array (used for local adaptive background estimate).
 */
function boxBlurFloat(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const r = Math.max(1, radius);

  // Horizontal pass with running sum
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, r); x++) {
      acc += src[row + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / count;
      const nextRight = x + r + 1;
      if (nextRight < w) {
        acc += src[row + nextRight];
        count++;
      }
      const dropLeft = x - r;
      if (dropLeft >= 0) {
        acc -= src[row + dropLeft];
        count--;
      }
    }
  }

  // Vertical pass with running sum
  for (let x = 0; x < w; x++) {
    let acc = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, r); y++) {
      acc += tmp[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc / count;
      const nextBot = y + r + 1;
      if (nextBot < h) {
        acc += tmp[nextBot * w + x];
        count++;
      }
      const dropTop = y - r;
      if (dropTop >= 0) {
        acc -= tmp[dropTop * w + x];
        count--;
      }
    }
  }

  return dst;
}

/**
 * Tight Glyph + Halo Segmentation Mask for Floating Text.
 * Never erases the entire rectangular box_2d — only masks detected text strokes +
 * their contrasting white/black outer halo so untouched artwork pixels between letters
 * remain intact as structural anchors for exemplar patch synthesis.
 */
export function buildTightGlyphHaloMask(
  roi: ImageData,
  boxInRoi: { x: number; y: number; w: number; h: number },
  options: GlyphMaskOptions = {}
): Uint8Array {
  const { width: w, height: h, data } = roi;
  const total = w * h;
  const lumArr = new Float32Array(total);
  const satArr = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    lumArr[i] = luma(r, g, b);
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    satArr[i] = maxC - minC;
  }

  // Adaptive local background luminance estimate
  const bgLum = boxBlurFloat(lumArr, w, h, 8);
  const bgSat = boxBlurFloat(satArr, w, h, 8);

  const bx0 = clamp(Math.floor(boxInRoi.x), 0, w - 1);
  const by0 = clamp(Math.floor(boxInRoi.y), 0, h - 1);
  const bx1 = clamp(Math.ceil(boxInRoi.x + boxInRoi.w), bx0 + 1, w);
  const by1 = clamp(Math.ceil(boxInRoi.y + boxInRoi.h), by0 + 1, h);
  const boxArea = Math.max(1, (bx1 - bx0) * (by1 - by0));

  const hintLum = parseHexLuminance(options.textColor);
  const preferDarkText = hintLum !== null ? hintLum < 128 : null;

  // Step 1: Candidate glyph core pixels inside box_2d (plus 2px slack to check border bleed)
  const cand = new Uint8Array(total);
  const candPolarity = new Int8Array(total); // -1 = dark text, +1 = light text, 2 = colored text
  const scanX0 = Math.max(0, bx0 - 4);
  const scanY0 = Math.max(0, by0 - 4);
  const scanX1 = Math.min(w, bx1 + 4);
  const scanY1 = Math.min(h, by1 + 4);

  for (let y = scanY0; y < scanY1; y++) {
    for (let x = scanX0; x < scanX1; x++) {
      const i = y * w + x;
      const L = lumArr[i];
      const bg = bgLum[i];
      const S = satArr[i];
      const bS = bgSat[i];

      const isDarkCore =
        (L < 78 && bg - L > 32) || (preferDarkText === true && L < 95 && bg - L > 22);
      const isLightCore =
        (L > 198 && L - bg > 32) || (preferDarkText === false && L > 180 && L - bg > 22);
      const isColorCore = S > 70 && S - bS > 32 && Math.abs(L - bg) > 18;

      if (isDarkCore && preferDarkText !== false) {
        cand[i] = 1;
        candPolarity[i] = -1;
      } else if (isLightCore && preferDarkText !== true) {
        cand[i] = 1;
        candPolarity[i] = 1;
      } else if (isColorCore) {
        cand[i] = 1;
        candPolarity[i] = 2;
      } else if (preferDarkText === null && (isDarkCore || isLightCore)) {
        cand[i] = 1;
        candPolarity[i] = isDarkCore ? -1 : 1;
      }
    }
  }

  // Step 2: Connected component filtering (keep glyph-like components inside box, discard borders/slabs)
  const visited = new Uint8Array(total);
  const glyphMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  const compPixels: number[] = [];

  for (let y = by0; y < by1; y++) {
    for (let x = bx0; x < bx1; x++) {
      const start = y * w + x;
      if (!cand[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      compPixels.length = 0;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let touchesOutside = false;

      while (head < tail) {
        const cur = queue[head++];
        compPixels.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cx <= scanX0 || cx >= scanX1 - 1 || cy <= scanY0 || cy >= scanY1 - 1) {
          touchesOutside = true;
        }

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < scanY0 || ny >= scanY1) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < scanX0 || nx >= scanX1) continue;
            const ni = ny * w + nx;
            if (cand[ni] && !visited[ni]) {
              visited[ni] = 1;
              queue[tail++] = ni;
            }
          }
        }
      }

      const area = compPixels.length;
      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;

      // Discard tiny noise (< 4px)
      if (area < 4) continue;

      // Discard long continuous panel borders or large solid background slabs extending outside box
      const spansAlmostAll =
        cw > (bx1 - bx0) * 0.9 && ch > (by1 - by0) * 0.9 && area > boxArea * 0.65;
      const isBorderLine =
        touchesOutside &&
        ((cw > (bx1 - bx0) * 0.85 && ch < 6) || (ch > (by1 - by0) * 0.85 && cw < 6));
      if (spansAlmostAll || isBorderLine) continue;

      for (let k = 0; k < area; k++) {
        const pi = compPixels[k];
        const px = pi % w;
        const py = (pi - px) / w;
        if (px >= bx0 && px < bx1 && py >= by0 && py < by1) {
          glyphMask[pi] = 1;
        }
      }
    }
  }

  // Fallback: if strict filter found too few pixels (< 1.5% of box), relax inside box_2d
  let glyphCount = 0;
  for (let i = 0; i < total; i++) {
    if (glyphMask[i]) glyphCount++;
  }
  if (glyphCount < Math.max(10, boxArea * 0.015)) {
    for (let y = by0; y < by1; y++) {
      for (let x = bx0; x < bx1; x++) {
        const i = y * w + x;
        if (Math.abs(lumArr[i] - bgLum[i]) > 28) {
          glyphMask[i] = 1;
        }
      }
    }
  }

  // Step 3: Contrasting Halo / White-Stroke Removal (hasOutline + haloExpand 0..6px)
  const haloRadius = clamp(
    Math.round(options.haloExpand ?? (options.hasOutline ? 3 : 2)),
    0,
    6
  );

  const combinedMask = new Uint8Array(glyphMask);

  if (haloRadius > 0) {
    // Expand outward up to haloRadius+1 pixels to absorb uniform contrasting halo pixels
    const searchR = haloRadius + 1;
    const searchR2 = searchR * searchR;

    for (let y = by0; y < by1; y++) {
      for (let x = bx0; x < bx1; x++) {
        const i = y * w + x;
        if (!glyphMask[i]) continue;
        const pol = candPolarity[i] || (lumArr[i] < 128 ? -1 : 1);

        const ny0 = Math.max(0, y - searchR);
        const ny1 = Math.min(h - 1, y + searchR);
        const nx0 = Math.max(0, x - searchR);
        const nx1 = Math.min(w - 1, x + searchR);

        for (let ny = ny0; ny <= ny1; ny++) {
          const dy = ny - y;
          for (let nx = nx0; nx <= nx1; nx++) {
            const dx = nx - x;
            if (dx * dx + dy * dy > searchR2) continue;
            const ni = ny * w + nx;
            if (combinedMask[ni]) continue;

            const nLum = lumArr[ni];
            const nSat = satArr[ni];
            // Dark text => absorb adjacent white/near-white protective halo
            if (pol <= 0 && nLum >= 205 && nSat < 42) {
              combinedMask[ni] = 1;
            }
            // Light text => absorb adjacent dark/black protective halo
            else if (pol > 0 && nLum <= 62 && nSat < 48) {
              combinedMask[ni] = 1;
            }
          }
        }
      }
    }
  }

  // Step 4: Tight 1px (or 2px if haloExpand >= 4) dilation to cleanly absorb anti-aliased fringes
  const dilateR = haloRadius >= 4 ? 2 : 1;
  const finalMask = new Uint8Array(combinedMask);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!combinedMask[i]) continue;
      for (let dy = -dilateR; dy <= dilateR; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -dilateR; dx <= dilateR; dx++) {
          if (dx * dx + dy * dy > dilateR * dilateR + 1) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          finalMask[ny * w + nx] = 1;
        }
      }
    }
  }

  return finalMask;
}

/**
 * Fast Smooth Diffusion Inpainting for smooth gradients, bubbles, and Diffusion brush mode.
 */
export function inpaintSmoothDiffusion(
  roi: ImageData,
  mask: Uint8Array,
  iterations = 18
): ImageData {
  const { width: w, height: h } = roi;
  const out = new Uint8ClampedArray(roi.data);
  const total = w * h;

  const unknownIndices: number[] = [];
  const filled = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (mask[i]) {
      unknownIndices.push(i);
    } else {
      filled[i] = 1;
    }
  }
  if (unknownIndices.length === 0) {
    return new ImageData(out, w, h);
  }

  // Pass 1: Onion-peel inward initialization from known boundary pixels
  let remaining = unknownIndices.slice();
  let guard = 0;
  while (remaining.length > 0 && guard < 200) {
    guard++;
    const nextRem: number[] = [];
    const newlyFilled: number[] = [];

    for (let k = 0; k < remaining.length; k++) {
      const idx = remaining[k];
      const x = idx % w;
      const y = (idx - x) / w;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let cnt = 0;

      if (x > 0 && filled[idx - 1]) {
        const p = (idx - 1) * 4;
        rSum += out[p];
        gSum += out[p + 1];
        bSum += out[p + 2];
        cnt++;
      }
      if (x < w - 1 && filled[idx + 1]) {
        const p = (idx + 1) * 4;
        rSum += out[p];
        gSum += out[p + 1];
        bSum += out[p + 2];
        cnt++;
      }
      if (y > 0 && filled[idx - w]) {
        const p = (idx - w) * 4;
        rSum += out[p];
        gSum += out[p + 1];
        bSum += out[p + 2];
        cnt++;
      }
      if (y < h - 1 && filled[idx + w]) {
        const p = (idx + w) * 4;
        rSum += out[p];
        gSum += out[p + 1];
        bSum += out[p + 2];
        cnt++;
      }

      if (cnt > 0) {
        const p = idx * 4;
        out[p] = Math.round(rSum / cnt);
        out[p + 1] = Math.round(gSum / cnt);
        out[p + 2] = Math.round(bSum / cnt);
        out[p + 3] = 255;
        newlyFilled.push(idx);
      } else {
        nextRem.push(idx);
      }
    }

    if (newlyFilled.length === 0) break;
    for (let k = 0; k < newlyFilled.length; k++) filled[newlyFilled[k]] = 1;
    remaining = nextRem;
  }

  // Pass 2: Harmonic smoothing iterations inside the masked region
  const copy = new Uint8ClampedArray(out);
  for (let iter = 0; iter < iterations; iter++) {
    for (let k = 0; k < unknownIndices.length; k++) {
      const idx = unknownIndices[k];
      const x = idx % w;
      const y = (idx - x) / w;
      if (x <= 0 || x >= w - 1 || y <= 0 || y >= h - 1) continue;
      const pL = (idx - 1) * 4;
      const pR = (idx + 1) * 4;
      const pU = (idx - w) * 4;
      const pD = (idx + w) * 4;
      const p = idx * 4;
      copy[p] = (out[pL] + out[pR] + out[pU] + out[pD]) >> 2;
      copy[p + 1] = (out[pL + 1] + out[pR + 1] + out[pU + 1] + out[pD + 1]) >> 2;
      copy[p + 2] = (out[pL + 2] + out[pR + 2] + out[pU + 2] + out[pD + 2]) >> 2;
    }
    for (let k = 0; k < unknownIndices.length; k++) {
      const p = unknownIndices[k] * 4;
      out[p] = copy[p];
      out[p + 1] = copy[p + 1];
      out[p + 2] = copy[p + 2];
    }
  }

  return new ImageData(out, w, h);
}

/**
 * Priority-Guided Exemplar Patch Inpainting (Criminisi-lite) in Pure TypeScript.
 * Reconstructs screentones, speed lines, gradients, and detailed lineart over tight
 * floating-text masks using Confidence x DataTerm priority ordering and coarse-to-fine
 * SSD patch matching within +-32px.
 */
export function inpaintExemplarPatch(
  roi: ImageData,
  mask: Uint8Array,
  options: ExemplarInpaintOptions = {}
): ImageData {
  const { width: w, height: h } = roi;
  const r = clamp(Math.round(options.patchRadius ?? 3), 2, 5); // 3 => 7x7, 4 => 9x9
  const searchRadius = clamp(Math.round(options.searchRadius ?? 32), 12, 48);
  const maxTimeMs = options.maxTimeMs ?? 140;

  const total = w * h;
  const out = new Uint8ClampedArray(roi.data);
  const unknown = new Uint8Array(mask);
  const confidence = new Float32Array(total);

  let remainingUnknown = 0;
  for (let i = 0; i < total; i++) {
    if (unknown[i]) {
      confidence[i] = 0;
      remainingUnknown++;
    } else {
      confidence[i] = 1;
    }
  }

  if (remainingUnknown === 0) {
    return new ImageData(out, w, h);
  }

  // Precompute integral image of initial mask so valid unmasked source patches check in O(1)
  const integral = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = (y + 1) * (w + 1);
    const prevOff = y * (w + 1);
    for (let x = 0; x < w; x++) {
      rowSum += mask[y * w + x] ? 1 : 0;
      integral[rowOff + x + 1] = integral[prevOff + x + 1] + rowSum;
    }
  }

  const validSource = new Uint8Array(total);
  let validSourceCount = 0;
  for (let y = r; y < h - r; y++) {
    const y0 = y - r;
    const y1 = y + r + 1;
    const r0 = y0 * (w + 1);
    const r1 = y1 * (w + 1);
    for (let x = r; x < w - r; x++) {
      const x0 = x - r;
      const x1 = x + r + 1;
      const sum = integral[r1 + x1] - integral[r0 + x1] - integral[r1 + x0] + integral[r0 + x0];
      if (sum === 0) {
        validSource[y * w + x] = 1;
        validSourceCount++;
      }
    }
  }

  // If ROI has zero completely unmasked patches, gracefully fall back to smooth diffusion
  if (validSourceCount === 0) {
    return inpaintSmoothDiffusion(roi, mask, 16);
  }

  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const patchArea = (2 * r + 1) * (2 * r + 1);

  // Helper: evaluate SSD between target patch (tx,ty) and candidate source patch (sx,sy)
  // over known pixels, with early-exit when exceeding bestSsd.
  const evalPatchSsd = (tx: number, ty: number, sx: number, sy: number, bestSsd: number): number => {
    let ssd = 0;
    for (let dy = -r; dy <= r; dy++) {
      const py = ty + dy;
      if (py < 0 || py >= h) continue;
      const qy = sy + dy;
      const pRow = py * w;
      const qRow = qy * w;
      for (let dx = -r; dx <= r; dx++) {
        const px = tx + dx;
        if (px < 0 || px >= w) continue;
        const pi = pRow + px;
        if (unknown[pi]) continue;
        const qi = qRow + sx + dx;
        const p4 = pi * 4;
        const q4 = qi * 4;
        const dr = out[p4] - out[q4];
        const dg = out[p4 + 1] - out[q4 + 1];
        const db = out[p4 + 2] - out[q4 + 2];
        ssd += dr * dr + dg * dg + db * db;
        if (ssd >= bestSsd) return ssd;
      }
    }
    return ssd;
  };

  let iterGuard = 0;
  while (remainingUnknown > 0 && iterGuard < 1500) {
    iterGuard++;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - startTime > maxTimeMs) {
      // Strict time budget guardrail: cleanly finish any remaining pixels with fast diffusion
      return inpaintSmoothDiffusion(new ImageData(out, w, h), unknown, 10);
    }

    // 1. Find highest-priority boundary pixel: Priority = Confidence * DataTerm
    let bestPx = -1;
    let bestPy = -1;
    let bestPriority = -1;
    let bestConf = 0;

    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = row + x;
        if (!unknown[idx]) continue;

        const kL = !unknown[idx - 1];
        const kR = !unknown[idx + 1];
        const kU = !unknown[idx - w];
        const kD = !unknown[idx + w];
        if (!(kL || kR || kU || kD)) continue;

        // Confidence term C(p): average confidence in patch around (x,y)
        let confSum = 0;
        for (let dy = -r; dy <= r; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          const nRow = ny * w;
          for (let dx = -r; dx <= r; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            confSum += confidence[nRow + nx];
          }
        }
        const C = confSum / patchArea;

        // Boundary normal n = gradient of unknown mask
        const nx = (unknown[idx + 1] ? 1 : 0) - (unknown[idx - 1] ? 1 : 0);
        const ny = (unknown[idx + w] ? 1 : 0) - (unknown[idx - w] ? 1 : 0);
        const nLen = Math.hypot(nx, ny) || 1;
        const unitNx = nx / nLen;
        const unitNy = ny / nLen;

        // Strongest local known image gradient hitting the boundary => isophote (-gy, gx)
        let maxGradMag = 0;
        let isoX = 0;
        let isoY = 0;
        const neighbors: [number, number][] = [];
        if (kL) neighbors.push([x - 1, y]);
        if (kR) neighbors.push([x + 1, y]);
        if (kU) neighbors.push([x, y - 1]);
        if (kD) neighbors.push([x, y + 1]);

        for (let n = 0; n < neighbors.length; n++) {
          const gxPos = neighbors[n][0];
          const gyPos = neighbors[n][1];
          if (gxPos <= 0 || gxPos >= w - 1 || gyPos <= 0 || gyPos >= h - 1) continue;
          const cIdx = gyPos * w + gxPos;
          if (unknown[cIdx - 1] || unknown[cIdx + 1] || unknown[cIdx - w] || unknown[cIdx + w]) {
            continue;
          }
          const lL = luma(out[(cIdx - 1) * 4], out[(cIdx - 1) * 4 + 1], out[(cIdx - 1) * 4 + 2]);
          const lR = luma(out[(cIdx + 1) * 4], out[(cIdx + 1) * 4 + 1], out[(cIdx + 1) * 4 + 2]);
          const lU = luma(out[(cIdx - w) * 4], out[(cIdx - w) * 4 + 1], out[(cIdx - w) * 4 + 2]);
          const lD = luma(out[(cIdx + w) * 4], out[(cIdx + w) * 4 + 1], out[(cIdx + w) * 4 + 2]);
          const gx = (lR - lL) * 0.5;
          const gy = (lD - lU) * 0.5;
          const mag = gx * gx + gy * gy;
          if (mag > maxGradMag) {
            maxGradMag = mag;
            isoX = -gy;
            isoY = gx;
          }
        }

        const D = Math.max(0.05, Math.abs(isoX * unitNx + isoY * unitNy) / 255);
        const priority = C * D;

        if (priority > bestPriority) {
          bestPriority = priority;
          bestPx = x;
          bestPy = y;
          bestConf = C;
        }
      }
    }

    if (bestPx < 0) {
      // Edge pixels on ROI border remaining
      return inpaintSmoothDiffusion(new ImageData(out, w, h), unknown, 8);
    }

    // 2. Coarse-to-fine exemplar search within +-searchRadius
    const sxMin = Math.max(r, bestPx - searchRadius);
    const sxMax = Math.min(w - 1 - r, bestPx + searchRadius);
    const syMin = Math.max(r, bestPy - searchRadius);
    const syMax = Math.min(h - 1 - r, bestPy + searchRadius);

    let bestSx = -1;
    let bestSy = -1;
    let bestSsd = Infinity;

    // Coarse pass: step 2px
    for (let sy = syMin; sy <= syMax; sy += 2) {
      const sRow = sy * w;
      for (let sx = sxMin; sx <= sxMax; sx += 2) {
        if (!validSource[sRow + sx]) continue;
        const ssd = evalPatchSsd(bestPx, bestPy, sx, sy, bestSsd);
        if (ssd < bestSsd) {
          bestSsd = ssd;
          bestSx = sx;
          bestSy = sy;
        }
      }
    }

    // Fine pass: 1px local refinement around best coarse match
    if (bestSx >= 0) {
      const fxMin = Math.max(sxMin, bestSx - 2);
      const fxMax = Math.min(sxMax, bestSx + 2);
      const fyMin = Math.max(syMin, bestSy - 2);
      const fyMax = Math.min(syMax, bestSy + 2);
      for (let sy = fyMin; sy <= fyMax; sy++) {
        const sRow = sy * w;
        for (let sx = fxMin; sx <= fxMax; sx++) {
          if (!validSource[sRow + sx]) continue;
          const ssd = evalPatchSsd(bestPx, bestPy, sx, sy, bestSsd);
          if (ssd < bestSsd) {
            bestSsd = ssd;
            bestSx = sx;
            bestSy = sy;
          }
        }
      }
    }

    if (bestSx < 0) {
      // No valid unmasked source inside local window; fallback to diffusion for remaining
      return inpaintSmoothDiffusion(new ImageData(out, w, h), unknown, 10);
    }

    // 3. Copy best-matching source patch into unknown pixels with subtle border seam blending
    for (let dy = -r; dy <= r; dy++) {
      const py = bestPy + dy;
      if (py < 0 || py >= h) continue;
      const qy = bestSy + dy;
      const isEdgeY = Math.abs(dy) === r;

      for (let dx = -r; dx <= r; dx++) {
        const px = bestPx + dx;
        if (px < 0 || px >= w) continue;
        const pi = py * w + px;
        if (!unknown[pi]) continue;

        const qx = bestSx + dx;
        const qi = qy * w + qx;
        const p4 = pi * 4;
        const q4 = qi * 4;

        let nr = out[q4];
        let ng = out[q4 + 1];
        let nb = out[q4 + 2];

        // Subtle seam blend on 1px outer border of the copied patch if adjacent to known pixels
        if (isEdgeY || Math.abs(dx) === r) {
          let knR = 0;
          let knG = 0;
          let knB = 0;
          let knCnt = 0;
          if (px > 0 && !unknown[pi - 1]) {
            knR += out[(pi - 1) * 4];
            knG += out[(pi - 1) * 4 + 1];
            knB += out[(pi - 1) * 4 + 2];
            knCnt++;
          }
          if (px < w - 1 && !unknown[pi + 1]) {
            knR += out[(pi + 1) * 4];
            knG += out[(pi + 1) * 4 + 1];
            knB += out[(pi + 1) * 4 + 2];
            knCnt++;
          }
          if (py > 0 && !unknown[pi - w]) {
            knR += out[(pi - w) * 4];
            knG += out[(pi - w) * 4 + 1];
            knB += out[(pi - w) * 4 + 2];
            knCnt++;
          }
          if (py < h - 1 && !unknown[pi + w]) {
            knR += out[(pi + w) * 4];
            knG += out[(pi + w) * 4 + 1];
            knB += out[(pi + w) * 4 + 2];
            knCnt++;
          }
          if (knCnt > 0) {
            nr = Math.round(nr * 0.82 + (knR / knCnt) * 0.18);
            ng = Math.round(ng * 0.82 + (knG / knCnt) * 0.18);
            nb = Math.round(nb * 0.82 + (knB / knCnt) * 0.18);
          }
        }

        out[p4] = nr;
        out[p4 + 1] = ng;
        out[p4 + 2] = nb;
        out[p4 + 3] = 255;
        unknown[pi] = 0;
        confidence[pi] = Math.max(0.2, bestConf);
        remainingUnknown--;
      }
    }
  }

  return new ImageData(out, w, h);
}

/**
 * Cleans a single floating text block directly on a 2D canvas context using
 * tight glyph + halo masking and exemplar patch inpainting (or smooth diffusion).
 */
export function cleanFloatingBlockOnCanvas(
  ctx: CanvasRenderingContext2D,
  block: Pick<TextBlock, 'box_2d' | 'textColor' | 'hasOutline' | 'haloExpand'>,
  imgW: number,
  imgH: number,
  mode: 'patch' | 'diffusion' = 'patch'
): void {
  const [ymin, xmin, ymax, xmax] = block.box_2d;
  const bx = (xmin / 1000) * imgW;
  const by = (ymin / 1000) * imgH;
  const bw = Math.max(12, ((xmax - xmin) / 1000) * imgW);
  const bh = Math.max(12, ((ymax - ymin) / 1000) * imgH);

  const rx0 = Math.max(0, Math.floor(bx - ROI_MARGIN));
  const ry0 = Math.max(0, Math.floor(by - ROI_MARGIN));
  const rx1 = Math.min(imgW, Math.ceil(bx + bw + ROI_MARGIN));
  const ry1 = Math.min(imgH, Math.ceil(by + bh + ROI_MARGIN));
  const rw = Math.max(1, rx1 - rx0);
  const rh = Math.max(1, ry1 - ry0);

  const roi = ctx.getImageData(rx0, ry0, rw, rh);
  const mask = buildTightGlyphHaloMask(
    roi,
    { x: bx - rx0, y: by - ry0, w: bw, h: bh },
    {
      textColor: block.textColor,
      hasOutline: block.hasOutline,
      haloExpand: block.haloExpand,
    }
  );

  const repaired =
    mode === 'patch'
      ? inpaintExemplarPatch(roi, mask, { patchRadius: 3, searchRadius: 32, maxTimeMs: 140 })
      : inpaintSmoothDiffusion(roi, mask, 20);

  ctx.putImageData(repaired, rx0, ry0);
}

/**
 * Applies a manual Magic Healing Brush stroke onto a 2D canvas context in either
 * 'diffusion' (smooth gradient/bubble fill) or 'patch' (exemplar texture synthesis) mode.
 */
export function applyHealingBrushOnCanvas(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
  brushSize: number,
  mode: HealingBrushMode,
  imgW: number,
  imgH: number
): void {
  if (points.length === 0) return;
  const half = Math.max(4, brushSize / 2);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const rx0 = Math.max(0, Math.floor(minX - half - ROI_MARGIN));
  const ry0 = Math.max(0, Math.floor(minY - half - ROI_MARGIN));
  const rx1 = Math.min(imgW, Math.ceil(maxX + half + ROI_MARGIN));
  const ry1 = Math.min(imgH, Math.ceil(maxY + half + ROI_MARGIN));
  const rw = Math.max(1, rx1 - rx0);
  const rh = Math.max(1, ry1 - ry0);

  // Rasterize brush stroke into a binary mask inside ROI
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = rw;
  maskCanvas.height = rh;
  const mctx = maskCanvas.getContext('2d');
  if (!mctx) return;

  mctx.lineCap = 'round';
  mctx.lineJoin = 'round';
  mctx.strokeStyle = '#FFFFFF';
  mctx.fillStyle = '#FFFFFF';
  mctx.lineWidth = Math.max(4, brushSize);

  if (points.length === 1) {
    mctx.beginPath();
    mctx.arc(points[0].x - rx0, points[0].y - ry0, half, 0, Math.PI * 2);
    mctx.fill();
  } else {
    mctx.beginPath();
    mctx.moveTo(points[0].x - rx0, points[0].y - ry0);
    for (let i = 1; i < points.length; i++) {
      mctx.lineTo(points[i].x - rx0, points[i].y - ry0);
    }
    mctx.stroke();
  }

  const maskRgba = mctx.getImageData(0, 0, rw, rh).data;
  const mask = new Uint8Array(rw * rh);
  for (let i = 0; i < rw * rh; i++) {
    if (maskRgba[i * 4 + 3] > 60) {
      mask[i] = 1;
    }
  }

  const roi = ctx.getImageData(rx0, ry0, rw, rh);
  const repaired =
    mode === 'patch'
      ? inpaintExemplarPatch(roi, mask, { patchRadius: 3, searchRadius: 32, maxTimeMs: 180 })
      : inpaintSmoothDiffusion(roi, mask, 22);

  ctx.putImageData(repaired, rx0, ry0);
}
