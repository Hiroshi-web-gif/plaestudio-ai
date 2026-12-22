import type { CompareMode, LayerVisibility, MangaPage, TextBlock } from '../types/studio';
import { buildCanvasFont, wrapThaiText } from './thaiTypography';

export interface RenderCompositeOptions {
  layers: LayerVisibility;
  /** True while holding "Before / After" compare button */
  forceOriginal?: boolean;
  /** Split slider mode */
  compareMode?: CompareMode;
  /** 0..1 position of vertical split divider */
  splitRatio?: number;
  /** Optional subtle guide outlines drawn directly on canvas */
  drawGuides?: boolean;
  /** Selected block ID (for export pass keep undefined) */
  selectedBlockId?: string | null;
  /** Export mode skips guides and uses full-quality rendering */
  forExport?: boolean;
}

function drawRoundedBgPatch(ctx: CanvasRenderingContext2D, block: TextBlock): void {
  const { style, width, height } = block;
  if (!style.bgPatchEnabled) return;

  const pad = style.bgPatchPadding;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, style.bgPatchOpacity));
  ctx.fillStyle = style.bgPatchColor;
  ctx.beginPath();
  ctx.roundRect(
    -width / 2 - pad,
    -height / 2 - pad,
    width + pad * 2,
    height + pad * 2,
    style.bgPatchRadius
  );
  ctx.fill();
  ctx.restore();
}

export function drawTextBlockOnCanvas(ctx: CanvasRenderingContext2D, block: TextBlock): void {
  const displayText = block.translatedText.trim();
  const hasPatch = block.style.bgPatchEnabled;
  if (!displayText && !hasPatch) return;

  const { style, x, y, width, height } = block;
  const cx = x + width / 2;
  const cy = y + height / 2;

  ctx.save();
  ctx.translate(cx, cy);
  if (style.rotation) {
    ctx.rotate((style.rotation * Math.PI) / 180);
  }

  // Optional solid/rounded background patch behind Thai lettering
  drawRoundedBgPatch(ctx, block);

  if (!displayText) {
    ctx.restore();
    return;
  }

  const padX = Math.max(6, Math.min(18, width * 0.06));
  const maxTextW = Math.max(20, width - padX * 2);

  ctx.font = buildCanvasFont(style);
  ctx.textBaseline = 'middle';
  ctx.textAlign = style.align;

  const lines = wrapThaiText(ctx, displayText, maxTextW);
  const lineH = style.fontSize * style.lineHeight;
  const totalH = lines.length * lineH;
  const startY = -totalH / 2 + lineH / 2;

  let drawX = 0;
  if (style.align === 'left') {
    drawX = -width / 2 + padX;
  } else if (style.align === 'right') {
    drawX = width / 2 - padX;
  }

  // Configure crisp round joins for Thai vowels & tone marks so strokes never spike
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  if (style.shadowEnabled) {
    ctx.shadowColor = style.shadowColor || 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = style.shadowBlur;
    ctx.shadowOffsetX = style.shadowOffsetX;
    ctx.shadowOffsetY = style.shadowOffsetY;
  }

  // Pass 1: Outer stroke BEFORE fill so Thai glyph interiors stay crisp and legible
  if (style.strokeWidth > 0) {
    ctx.strokeStyle = style.strokeColor || '#FFFFFF';
    ctx.lineWidth = style.strokeWidth * 2;
    for (let i = 0; i < lines.length; i++) {
      ctx.strokeText(lines[i], drawX, startY + i * lineH);
    }
  }

  // Pass 2: Main fill without duplicating heavy shadow if stroke already cast one
  if (style.strokeWidth > 0 && style.shadowEnabled) {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
  ctx.fillStyle = style.color || '#111111';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], drawX, startY + i * lineH);
  }

  ctx.restore();
}

function drawTranslatedLayer(
  ctx: CanvasRenderingContext2D,
  page: MangaPage,
  origImg: HTMLImageElement | null,
  cleanImg: HTMLImageElement | null,
  layers: LayerVisibility
): void {
  const { width, height } = page;

  if (layers.cleaned && cleanImg) {
    ctx.drawImage(cleanImg, 0, 0, width, height);
  } else if (layers.original && origImg) {
    ctx.drawImage(origImg, 0, 0, width, height);
  } else if (origImg && !layers.cleaned) {
    // Keep checkerboard visible when both base layers are toggled off
  }

  if (layers.text) {
    for (const block of page.blocks) {
      drawTextBlockOnCanvas(ctx, block);
    }
  }
}

export function renderPageComposite(
  canvas: HTMLCanvasElement,
  page: MangaPage,
  origImg: HTMLImageElement | null,
  cleanImg: HTMLImageElement | null,
  options: RenderCompositeOptions
): void {
  const width = page.width;
  const height = page.height;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);

  if (options.forceOriginal) {
    if (origImg) {
      ctx.drawImage(origImg, 0, 0, width, height);
    }
    return;
  }

  if (!options.forExport && options.compareMode === 'split') {
    const ratio = Math.max(0, Math.min(1, options.splitRatio ?? 0.5));
    const splitX = Math.round(width * ratio);

    // Left side: Original Before
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, height);
    ctx.clip();
    if (origImg) ctx.drawImage(origImg, 0, 0, width, height);
    ctx.restore();

    // Right side: Translated After
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, width - splitX, height);
    ctx.clip();
    drawTranslatedLayer(ctx, page, origImg, cleanImg, options.layers);
    ctx.restore();
    return;
  }

  drawTranslatedLayer(ctx, page, origImg, cleanImg, options.layers);

  if (!options.forExport && options.drawGuides) {
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    for (const b of page.blocks) {
      if (b.id === options.selectedBlockId) continue;
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.72)';
      ctx.strokeRect(b.x, b.y, b.width, b.height);
    }
    ctx.restore();
  }
}
