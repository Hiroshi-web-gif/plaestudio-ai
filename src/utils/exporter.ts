import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import type { MangaPage } from '../types/studio';
import { renderPageComposite } from './canvasRenderer';
import { loadImageElement } from './imageProcessing';
import { buildLayeredPsdBuffer } from './psdExporter';

async function ensureFontsReady(): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality = 0.94): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('ไม่สามารถสร้างไฟล์รูปภาพสำหรับส่งออกได้'));
      },
      mime,
      quality
    );
  });
}

export async function renderExportCanvas(page: MangaPage): Promise<HTMLCanvasElement> {
  await ensureFontsReady();
  const origImg = await loadImageElement(page.originalUrl);
  const cleanImg = page.cleanedUrl ? await loadImageElement(page.cleanedUrl) : null;

  const canvas = document.createElement('canvas');
  renderPageComposite(canvas, page, origImg, cleanImg, {
    layers: {
      original: true,
      cleaned: Boolean(cleanImg),
      text: true,
      guides: false,
    },
    forExport: true,
  });
  return canvas;
}

export async function exportCurrentPage(
  page: MangaPage,
  format: 'png' | 'webp'
): Promise<string> {
  const canvas = await renderExportCanvas(page);
  const mime = format === 'webp' ? 'image/webp' : 'image/png';
  const blob = await canvasToBlob(canvas, mime, format === 'webp' ? 0.93 : 1);
  const stem = page.name.replace(/\.[^.]+$/, '');
  const filename = `${stem}_TH.${format}`;
  triggerDownload(blob, filename);
  return filename;
}

export async function exportBatchZip(
  pages: MangaPage[],
  format: 'png' | 'webp',
  onProgress?: (current: number, total: number, name: string) => void
): Promise<string> {
  const zip = new JSZip();
  const mime = format === 'webp' ? 'image/webp' : 'image/png';

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    onProgress?.(i + 1, pages.length, page.name);
    const canvas = await renderExportCanvas(page);
    const blob = await canvasToBlob(canvas, mime, format === 'webp' ? 0.92 : 1);
    const stem = page.name.replace(/\.[^.]+$/, '');
    const outName = `${String(i + 1).padStart(3, '0')}_${stem}_TH.${format}`;
    zip.file(outName, blob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const filename = `PlaeStudio_Translated_${pages.length}pages.zip`;
  triggerDownload(zipBlob, filename);
  return filename;
}

const MAX_SAFE_CANVAS_HEIGHT = 16000;

/**
 * Vertically stitches all processed pages back into a single tall Manhwa PNG image.
 * Includes a safe browser canvas height guard to prevent silent blank output.
 */
export async function exportStitchedManhwaPng(
  pages: MangaPage[],
  onProgress?: (current: number, total: number, name: string) => void
): Promise<{ filename: string; wasScaled: boolean }> {
  if (pages.length === 0) {
    throw new Error('ไม่มีหน้าสำหรับต่อภาพยาว');
  }

  const targetWidth = Math.max(...pages.map((p) => p.width));
  const naturalTotalH = pages.reduce(
    (sum, p) => sum + Math.round((p.height / Math.max(1, p.width)) * targetWidth),
    0
  );

  let scale = 1;
  let wasScaled = false;
  if (naturalTotalH > MAX_SAFE_CANVAS_HEIGHT) {
    scale = MAX_SAFE_CANVAS_HEIGHT / naturalTotalH;
    wasScaled = true;
  }

  const outW = Math.max(1, Math.round(targetWidth * scale));
  const outH = Math.max(1, Math.round(naturalTotalH * scale));

  const stitch = document.createElement('canvas');
  stitch.width = outW;
  stitch.height = outH;
  const ctx = stitch.getContext('2d');
  if (!ctx) {
    throw new Error('ไม่สามารถสร้าง Canvas สำหรับต่อภาพยาวได้');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);

  let cursorY = 0;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    onProgress?.(i + 1, pages.length, page.name);
    const pageCanvas = await renderExportCanvas(page);
    const drawH = Math.round((page.height / Math.max(1, page.width)) * outW);
    ctx.drawImage(pageCanvas, 0, cursorY, outW, drawH);
    cursorY += drawH;
  }

  const blob = await canvasToBlob(stitch, 'image/png', 1);
  const filename = `PlaeStudio_Manhwa_Stitched_${pages.length}parts.png`;
  triggerDownload(blob, filename);
  return { filename, wasScaled };
}

/**
 * Exports the current page as a layered Photoshop `.psd` file client-side via `ag-psd`:
 *   - Original (hidden by default)
 *   - Cleaned Background
 *   - Thai Typography (opened group with individual cropped text layers)
 */
export async function exportCurrentPagePsd(page: MangaPage): Promise<string> {
  const compositeCanvas = await renderExportCanvas(page);
  const psdBuffer = await buildLayeredPsdBuffer(page, compositeCanvas);
  const blob = new Blob([psdBuffer], { type: 'image/vnd.adobe.photoshop' });
  const stem = page.name.replace(/\.[^.]+$/, '');
  const filename = `${stem}_TH.psd`;
  triggerDownload(blob, filename);
  return filename;
}

/**
 * Exports all pages in sorted order as layered Photoshop `.psd` files bundled inside a `.zip`.
 */
export async function exportBatchPsdZip(
  pages: MangaPage[],
  onProgress?: (current: number, total: number, name: string) => void
): Promise<string> {
  const zip = new JSZip();

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    onProgress?.(i + 1, pages.length, page.name);
    const compositeCanvas = await renderExportCanvas(page);
    const psdBuffer = await buildLayeredPsdBuffer(page, compositeCanvas);
    const stem = page.name.replace(/\.[^.]+$/, '');
    const outName = `${String(i + 1).padStart(3, '0')}_${stem}_TH.psd`;
    zip.file(outName, psdBuffer);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const filename = `PlaeStudio_PSD_Layered_${pages.length}pages.zip`;
  triggerDownload(zipBlob, filename);
  return filename;
}

/**
 * Combines all translated pages into a single readable PDF file client-side via `jspdf`,
 * matching each page's exact aspect ratio edge-to-edge in points.
 */
export async function exportAllPagesPdf(
  pages: MangaPage[],
  onProgress?: (current: number, total: number, name: string) => void
): Promise<string> {
  if (pages.length === 0) {
    throw new Error('ไม่มีหน้าสำหรับส่งออกเป็น PDF');
  }

  let pdf: jsPDF | null = null;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    onProgress?.(i + 1, pages.length, page.name);
    const canvas = await renderExportCanvas(page);
    const imgData = canvas.toDataURL('image/jpeg', 0.92);

    const ptW = Math.max(72, Math.round(page.width * 0.75));
    const ptH = Math.max(72, Math.round(page.height * 0.75));
    const orientation: 'portrait' | 'landscape' = ptW > ptH ? 'landscape' : 'portrait';

    if (!pdf) {
      pdf = new jsPDF({
        orientation,
        unit: 'pt',
        format: [ptW, ptH],
        compress: true,
      });
    } else {
      pdf.addPage([ptW, ptH], orientation);
    }

    pdf.addImage(imgData, 'JPEG', 0, 0, ptW, ptH, undefined, 'FAST');
  }

  const pdfBlob = pdf!.output('blob');
  const filename = `PlaeStudio_Translated_${pages.length}pages.pdf`;
  triggerDownload(pdfBlob, filename);
  return filename;
}
