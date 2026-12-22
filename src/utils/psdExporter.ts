import { writePsd, type Layer, type Psd } from 'ag-psd';
import type { MangaPage, TextBlock } from '../types/studio';
import { CATEGORY_META } from '../types/studio';
import { drawTextBlockOnCanvas } from './canvasRenderer';
import { loadImageElement } from './imageProcessing';

async function ensureFontsReady(): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

/**
 * Renders a single translated text block onto a transparent canvas cropped tightly to
 * its non-zero alpha pixel bounds so Photoshop/Photopea/Clip Studio gets clean individual layers.
 */
function renderSingleTextBlockLayer(
  block: TextBlock,
  index: number,
  pageW: number,
  pageH: number
): Layer | null {
  if (!block.translatedText.trim() && !block.style.bgPatchEnabled) {
    return null;
  }

  const scratch = createCanvas(pageW, pageH);
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  drawTextBlockOnCanvas(ctx, block);

  // Generous search box around rotated/stroked/shadowed/patched block
  const cx = block.x + block.width / 2;
  const cy = block.y + block.height / 2;
  const halfDiag = Math.ceil(
    Math.hypot(block.width, block.height) * 0.65 +
      block.style.bgPatchPadding +
      block.style.strokeWidth * 2 +
      block.style.shadowBlur +
      24
  );

  const sx = Math.max(0, Math.floor(cx - halfDiag));
  const sy = Math.max(0, Math.floor(cy - halfDiag));
  const ex = Math.min(pageW, Math.ceil(cx + halfDiag));
  const ey = Math.min(pageH, Math.ceil(cy + halfDiag));
  const sw = ex - sx;
  const sh = ey - sy;
  if (sw <= 0 || sh <= 0) return null;

  const imgData = ctx.getImageData(sx, sy, sw, sh).data;
  let minX = sw;
  let minY = sh;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < sh; y++) {
    const rowOff = y * sw * 4;
    for (let x = 0; x < sw; x++) {
      if (imgData[rowOff + x * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Skip empty/transparent blocks so ag-psd never receives a 0x0 layer canvas
  if (maxX < minX || maxY < minY) return null;

  const pad = 2;
  const cropX = Math.max(0, sx + minX - pad);
  const cropY = Math.max(0, sy + minY - pad);
  const cropRight = Math.min(pageW, sx + maxX + 1 + pad);
  const cropBottom = Math.min(pageH, sy + maxY + 1 + pad);
  const cropW = cropRight - cropX;
  const cropH = cropBottom - cropY;
  if (cropW <= 0 || cropH <= 0) return null;

  const cropped = createCanvas(cropW, cropH);
  const cropCtx = cropped.getContext('2d');
  if (!cropCtx) return null;
  cropCtx.drawImage(scratch, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  const rawLabel = (block.translatedText || block.originalText || 'ข้อความ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);
  const catLabel = CATEGORY_META[block.category].label;

  return {
    name: `#${index + 1} ${catLabel} - ${rawLabel}`,
    left: cropX,
    top: cropY,
    canvas: cropped,
    hidden: false,
  };
}

/**
 * Builds a layered Photoshop PSD binary (`ArrayBuffer`) fully client-side using `ag-psd`.
 * Verified ag-psd v34 layer order (`children` is bottom-to-top in Photoshop):
 *   1. "Original" (bottom, hidden by default)
 *   2. "Cleaned Background" (middle, visible)
 *   3. "Thai Typography" (top opened folder group containing each text box layer)
 */
export async function buildLayeredPsdBuffer(
  page: MangaPage,
  compositeCanvas: HTMLCanvasElement
): Promise<ArrayBuffer> {
  await ensureFontsReady();

  const origImg = await loadImageElement(page.originalUrl);
  const cleanImg = page.cleanedUrl ? await loadImageElement(page.cleanedUrl) : null;

  const originalCanvas = createCanvas(page.width, page.height);
  const origCtx = originalCanvas.getContext('2d');
  if (origCtx) {
    origCtx.drawImage(origImg, 0, 0, page.width, page.height);
  }

  const cleanedCanvas = createCanvas(page.width, page.height);
  const cleanCtx = cleanedCanvas.getContext('2d');
  if (cleanCtx) {
    cleanCtx.drawImage(cleanImg ?? origImg, 0, 0, page.width, page.height);
  }

  const textLayers = page.blocks
    .map((block, idx) => renderSingleTextBlockLayer(block, idx, page.width, page.height))
    .filter((layer): layer is Layer => layer !== null);

  const psd: Psd = {
    width: page.width,
    height: page.height,
    canvas: compositeCanvas,
    children: [
      {
        name: 'Original',
        left: 0,
        top: 0,
        canvas: originalCanvas,
        hidden: true,
      },
      {
        name: 'Cleaned Background',
        left: 0,
        top: 0,
        canvas: cleanedCanvas,
        hidden: false,
      },
      {
        name: 'Thai Typography',
        opened: true,
        hidden: false,
        children: textLayers,
      },
    ],
  };

  return writePsd(psd);
}
