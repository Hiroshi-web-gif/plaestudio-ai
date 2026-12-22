import type { BlockStyle, DetectedRawBlock, TextBlock, ThaiFontFamily } from '../types/studio';

const thaiWordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('th', { granularity: 'word' })
    : null;

const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('th', { granularity: 'grapheme' })
    : null;

function splitThaiWords(paragraph: string): string[] {
  if (!paragraph) return [];
  if (thaiWordSegmenter) {
    return Array.from(thaiWordSegmenter.segment(paragraph), (s) => s.segment);
  }
  return paragraph.split(/(\s+)/);
}

function splitGraphemes(token: string): string[] {
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(token), (s) => s.segment);
  }
  return Array.from(token);
}

/**
 * Wraps Thai text accurately using Intl.Segmenter('th', { granularity: 'word' })
 * so Thai words are never broken mid-syllable. Preserves explicit newlines and falls
 * back to grapheme wrapping only when a single unbroken token exceeds maxWidth.
 */
export function wrapThaiText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const safeMaxWidth = Math.max(24, maxWidth);
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }

    const tokens = splitThaiWords(paragraph);
    let currentLine = '';

    for (const token of tokens) {
      const candidate = currentLine + token;
      const trimmedCandidate = candidate.trimStart();

      if (ctx.measureText(trimmedCandidate).width <= safeMaxWidth) {
        currentLine = trimmedCandidate;
        continue;
      }

      // If current line already has text, flush it before testing the token on a fresh line
      if (currentLine.trim().length > 0) {
        lines.push(currentLine.trimEnd());
        currentLine = '';
      }

      const freshToken = token.trimStart();
      if (!freshToken) continue;

      if (ctx.measureText(freshToken).width <= safeMaxWidth) {
        currentLine = freshToken;
      } else {
        // Ultra-long single token (e.g. "ครืนนนนนนนนนน!!"): break cleanly on grapheme boundaries
        const graphemes = splitGraphemes(freshToken);
        let chunk = '';
        for (const g of graphemes) {
          if (ctx.measureText(chunk + g).width > safeMaxWidth && chunk.length > 0) {
            lines.push(chunk);
            chunk = g;
          } else {
            chunk += g;
          }
        }
        currentLine = chunk;
      }
    }

    if (currentLine.trim().length > 0) {
      lines.push(currentLine.trimEnd());
    }
  }

  return lines.length > 0 ? lines : [''];
}

export function buildCanvasFont(style: Pick<BlockStyle, 'fontFamily' | 'fontWeight' | 'italic' | 'fontSize'>): string {
  const italic = style.italic ? 'italic ' : '';
  return `${italic}${style.fontWeight} ${Math.round(style.fontSize)}px "${style.fontFamily}", "Noto Sans Thai", sans-serif`;
}

export function isDarkColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum < 130;
}

/**
 * Converts Gemini's native normalized 0-1000 [ymin, xmin, ymax, xmax] bounding box
 * to exact full-resolution pixel coordinates. Vertical Japanese boxes get subtle extra
 * horizontal breathing room so horizontal Thai text sits comfortably inside the bubble.
 */
export function normalizedBoxToPixelRect(
  box_2d: [number, number, number, number],
  imgW: number,
  imgH: number,
  isVertical: boolean
): { x: number; y: number; width: number; height: number } {
  const [ymin, xmin, ymax, xmax] = box_2d;
  let x = (xmin / 1000) * imgW;
  let y = (ymin / 1000) * imgH;
  let width = Math.max(36, ((xmax - xmin) / 1000) * imgW);
  let height = Math.max(32, ((ymax - ymin) / 1000) * imgH);

  // When translating vertical manga bubbles into horizontal Thai, expand very narrow boxes modestly
  if (isVertical && width < height * 0.72) {
    const cx = x + width / 2;
    const expandedW = Math.min(imgW * 0.36, Math.max(width * 1.28, height * 0.62));
    width = expandedW;
    x = Math.max(4, Math.min(imgW - width - 4, cx - width / 2));
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function buildDefaultBlockStyle(
  raw: Pick<DetectedRawBlock, 'category' | 'textColor' | 'bgColor' | 'hasBubble' | 'hasOutline'>,
  imgW: number
): BlockStyle {
  const baseFont = Math.max(16, Math.min(34, Math.round(imgW * 0.025)));
  const darkBg = isDarkColor(raw.bgColor);
  const isFloating = raw.hasBubble === false;

  let fontFamily: ThaiFontFamily = 'Prompt';
  let fontWeight: BlockStyle['fontWeight'] = 600;
  let italic = false;
  let fontSize = baseFont;
  let strokeWidth = darkBg ? 2 : 0;
  let strokeColor = darkBg ? '#000000' : '#FFFFFF';
  let color = darkBg ? '#FFFFFF' : raw.textColor || '#111111';
  let shadowEnabled = false;
  let rotation = 0;

  if (raw.category === 'shout') {
    fontFamily = 'Kanit';
    fontWeight = 800;
    fontSize = Math.round(baseFont * 1.18);
    strokeWidth = darkBg ? 3 : 2;
    strokeColor = darkBg ? '#000000' : '#FFFFFF';
  } else if (raw.category === 'thought') {
    fontFamily = 'Mali';
    fontWeight = 600;
    italic = true;
    fontSize = Math.round(baseFont * 0.96);
  } else if (raw.category === 'narration') {
    fontFamily = 'Sarabun';
    fontWeight = 600;
    fontSize = Math.round(baseFont * 0.94);
  } else if (raw.category === 'sfx') {
    fontFamily = 'Sriracha';
    fontWeight = 700;
    fontSize = Math.round(baseFont * 1.55);
    color = raw.textColor && raw.textColor !== '#000000' ? raw.textColor : '#FFFFFF';
    strokeColor = isDarkColor(color) ? '#FFFFFF' : '#111827';
    strokeWidth = Math.max(3.5, Math.round(baseFont * 0.16));
    shadowEnabled = true;
    rotation = -5;
  }

  // Smart Auto-Stroke for Floating Thai Text (hasBubble === false)
  if (isFloating) {
    const darkText = isDarkColor(color);
    strokeColor = darkText ? '#FFFFFF' : '#000000';
    strokeWidth = Math.max(3.5, strokeWidth);
  }

  return {
    fontFamily,
    fontSize,
    fontWeight,
    italic,
    lineHeight: raw.category === 'sfx' ? 1.1 : 1.32,
    align: 'center',
    color,
    strokeColor,
    strokeWidth,
    shadowEnabled,
    shadowColor: 'rgba(0, 0, 0, 0.55)',
    shadowBlur: 6,
    shadowOffsetX: 1,
    shadowOffsetY: 2,
    rotation,
    bgPatchEnabled: false,
    bgPatchColor: raw.bgColor || '#FFFFFF',
    bgPatchOpacity: 0.92,
    bgPatchRadius: 12,
    bgPatchPadding: 6,
  };
}

let measureCanvas: HTMLCanvasElement | null = null;
function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas');
  }
  return measureCanvas.getContext('2d');
}

/**
 * Calculates the optimal Thai font size so wrapped text fits neatly inside
 * a bubble's pixel dimensions with comfortable inner padding.
 */
export function autoFitBlockFontSize(
  block: Pick<TextBlock, 'width' | 'height' | 'style' | 'translatedText' | 'originalText' | 'category'>,
  overrideText?: string
): number {
  const ctx = getMeasureContext();
  const text = (overrideText ?? block.translatedText ?? block.originalText ?? '').trim();
  if (!ctx || !text) return block.style.fontSize;

  const padRatio = block.category === 'shout' ? 0.14 : 0.08;
  const padX = Math.max(8, Math.min(26, block.width * padRatio));
  const padY = Math.max(6, Math.min(22, block.height * padRatio));
  const maxW = Math.max(24, block.width - padX * 2);
  const maxH = Math.max(20, block.height - padY * 2);

  const minSize = 11;
  const maxSize = block.category === 'sfx' ? 96 : 64;

  let lo = minSize;
  let hi = maxSize;
  let best = minSize;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    ctx.font = buildCanvasFont({ ...block.style, fontSize: mid });
    const lines = wrapThaiText(ctx, text, maxW);
    const totalH = lines.length * mid * block.style.lineHeight;

    // Also guard against a single oversized glyph overflowing maxW
    const widest = lines.reduce((acc, line) => Math.max(acc, ctx.measureText(line).width), 0);

    if (totalH <= maxH && widest <= maxW * 1.04) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return best;
}

export function rawBlockToTextBlock(
  raw: DetectedRawBlock,
  imgW: number,
  imgH: number
): TextBlock {
  const rect = normalizedBoxToPixelRect(raw.box_2d, imgW, imgH, raw.isVertical);
  const style = buildDefaultBlockStyle(raw, imgW);
  const block: TextBlock = {
    ...raw,
    translatedText: '',
    ...rect,
    style,
  };
  block.style.fontSize = autoFitBlockFontSize(block, raw.originalText);
  return block;
}
