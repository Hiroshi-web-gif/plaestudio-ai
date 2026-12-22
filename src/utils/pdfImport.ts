import { getDocument, PDFWorker } from 'pdfjs-dist';
import PdfJsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline';

export interface RenderedPdfEntry {
  name: string;
  blob: Blob;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('ไม่สามารถแปลงหน้า PDF เป็นภาพ PNG ได้'));
      },
      'image/png',
      1
    );
  });
}

/**
 * Renders every page of a PDF file into high-resolution PNG image blobs fully client-side
 * using pdfjs-dist with an inline Vite Web Worker (no external CDN fetch required).
 */
export async function renderPdfFileToEntries(
  blob: Blob,
  fileName: string,
  onProgress?: (label: string) => void
): Promise<RenderedPdfEntry[]> {
  const data = new Uint8Array(await blob.arrayBuffer());
  const stem = fileName.replace(/\.[^.]+$/, '');
  const worker = PDFWorker.create({ port: new PdfJsWorker() });
  const loadingTask = getDocument({ data, worker });
  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;

  try {
    pdfDoc = await loadingTask.promise;
    const total = pdfDoc.numPages;
    const entries: RenderedPdfEntry[] = [];

    for (let pageNum = 1; pageNum <= total; pageNum++) {
      onProgress?.(`กำลังแปลง PDF ${fileName} (หน้า ${pageNum}/${total})...`);
      const pdfPage = await pdfDoc.getPage(pageNum);
      const baseViewport = pdfPage.getViewport({ scale: 1 });

      // Render crisp manga/manhwa reading resolution while capping extreme heights
      let scale = Math.min(2.5, Math.max(1.5, 1800 / Math.max(1, baseViewport.width)));
      if (baseViewport.height * scale > 12000) {
        scale = 12000 / Math.max(1, baseViewport.height);
      }

      const viewport = pdfPage.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        pdfPage.cleanup();
        throw new Error('ไม่สามารถสร้าง Canvas สำหรับแสดงหน้า PDF ได้');
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await pdfPage.render({ canvas, viewport }).promise;
      pdfPage.cleanup();

      const pngBlob = await canvasToPngBlob(canvas);
      entries.push({
        name: `${stem}_p${String(pageNum).padStart(3, '0')}.png`,
        blob: pngBlob,
      });
    }

    return entries;
  } finally {
    if (pdfDoc) {
      await pdfDoc.cleanup().catch(() => undefined);
    }
    await loadingTask.destroy().catch(() => undefined);
    worker.destroy();
  }
}
