import type { DetectedRawBlock, MangaPage, TextBlock } from '../types/studio';
import { createApiImagePayload, loadImageElement, sliceTallCanvas } from './imageProcessing';
import { autoFitBlockFontSize, buildDefaultBlockStyle, normalizedBoxToPixelRect } from './thaiTypography';
import mangaArtUrl from '../assets/samples/manga_art.jpg?inline';
import manhwaPanel1Url from '../assets/samples/manhwa_1.jpg?inline';
import manhwaPanel2Url from '../assets/samples/manhwa_2.jpg?inline';

interface BubbleSpec {
  id: string;
  /** [ymin, xmin, ymax, xmax] normalized 0-1000 */
  box_2d: [number, number, number, number];
  originalText: string;
  thaiText: string;
  category: DetectedRawBlock['category'];
  isVertical: boolean;
  shape: 'oval' | 'burst' | 'rect' | 'sfx';
  bgColor: string;
  textColor: string;
  drawLines: string[];
  font?: string;
}

function drawSpeechBubble(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: BubbleSpec,
  includeText: boolean
): void {
  const [ymin, xmin, ymax, xmax] = spec.box_2d;
  const bx = (xmin / 1000) * w;
  const by = (ymin / 1000) * h;
  const bw = ((xmax - xmin) / 1000) * w;
  const bh = ((ymax - ymin) / 1000) * h;
  const cx = bx + bw / 2;
  const cy = by + bh / 2;

  ctx.save();
  if (spec.shape === 'oval') {
    ctx.fillStyle = spec.bgColor;
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = Math.max(3, w * 0.004);
    ctx.beginPath();
    ctx.ellipse(cx, cy, bw * 0.56, bh * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (spec.shape === 'burst') {
    ctx.fillStyle = spec.bgColor;
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = Math.max(3, w * 0.004);
    const spikes = 16;
    const outerRx = bw * 0.68;
    const outerRy = bh * 0.68;
    const innerRx = bw * 0.51;
    const innerRy = bh * 0.51;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const angle = (i * Math.PI) / spikes;
      const rx = i % 2 === 0 ? outerRx : innerRx;
      const ry = i % 2 === 0 ? outerRy : innerRy;
      const px = cx + Math.cos(angle) * rx;
      const py = cy + Math.sin(angle) * ry;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (spec.shape === 'rect') {
    ctx.fillStyle = spec.bgColor;
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = Math.max(3, w * 0.0035);
    ctx.beginPath();
    ctx.roundRect(bx - 10, by - 10, bw + 20, bh + 20, 8);
    ctx.fill();
    ctx.stroke();
  }

  if (includeText) {
    ctx.fillStyle = spec.textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (spec.shape === 'sfx') {
      ctx.font = spec.font || `900 ${Math.round(bw * 0.28)}px sans-serif`;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#111111';
      ctx.translate(cx, cy);
      ctx.rotate((-7 * Math.PI) / 180);
      ctx.strokeText(spec.drawLines[0], 0, 0);
      ctx.fillText(spec.drawLines[0], 0, 0);
    } else if (spec.isVertical) {
      const cols = spec.drawLines;
      const colW = Math.min(34, (bw * 0.78) / Math.max(1, cols.length));
      const fontSize = Math.max(19, Math.min(28, Math.round(colW * 0.85)));
      ctx.font = `700 ${fontSize}px "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif`;
      const totalColW = (cols.length - 1) * (colW + 4);
      cols.forEach((col, cIdx) => {
        const colX = cx + totalColW / 2 - cIdx * (colW + 4);
        const chars = Array.from(col);
        const charH = fontSize * 1.08;
        const startY = cy - ((chars.length - 1) * charH) / 2;
        chars.forEach((ch, chIdx) => {
          ctx.fillText(ch, colX, startY + chIdx * charH);
        });
      });
    } else {
      const fontSize = Math.max(20, Math.min(30, Math.round(w * 0.03)));
      ctx.font = spec.font || `700 ${fontSize}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
      const lh = fontSize * 1.35;
      const startY = cy - ((spec.drawLines.length - 1) * lh) / 2;
      spec.drawLines.forEach((line, i) => {
        ctx.fillText(line, cx, startY + i * lh);
      });
    }
  }

  ctx.restore();
}

function buildDemoBlocks(specs: BubbleSpec[], imgW: number, imgH: number): TextBlock[] {
  return specs.map((spec) => {
    const rect = normalizedBoxToPixelRect(spec.box_2d, imgW, imgH, spec.isVertical);
    const style = buildDefaultBlockStyle(spec, imgW);
    const block: TextBlock = {
      id: spec.id,
      box_2d: spec.box_2d,
      originalText: spec.originalText,
      translatedText: spec.thaiText,
      category: spec.category,
      textColor: spec.textColor,
      bgColor: spec.bgColor,
      isVertical: spec.isVertical,
      ...rect,
      style,
    };
    block.style.fontSize = autoFitBlockFontSize(block, spec.thaiText);
    return block;
  });
}

/**
 * Generates an authentic black-and-white Japanese fantasy manga sample page (900x1350)
 * backed by the generated artwork in /samples/manga_art.jpg with crisp speech bubbles.
 */
export async function createSampleMangaPage(): Promise<MangaPage> {
  const art = await loadImageElement(mangaArtUrl);
  const w = 900;
  const h = 1350;

  const specs: BubbleSpec[] = [
    {
      id: 'm_b1',
      box_2d: [55, 725, 225, 920],
      originalText: 'おい、見ろよ！あれが伝説の聖剣か…！',
      thaiText: 'เฮ้ ดูนั่นสิ!\nนั่นคือดาบศักดิ์สิทธิ์\nในตำนานงั้นเหรอ…!',
      category: 'dialogue',
      isVertical: true,
      shape: 'oval',
      bgColor: '#FFFFFF',
      textColor: '#111111',
      drawLines: ['おい、', '見ろよ！', 'あれが', '聖剣か！'],
    },
    {
      id: 'm_b2',
      box_2d: [65, 80, 175, 315],
      originalText: '古代の遺跡 — 最深部',
      thaiText: 'ซากโบราณสถาน — ชั้นในสุด',
      category: 'narration',
      isVertical: false,
      shape: 'rect',
      bgColor: '#F8FAFC',
      textColor: '#111111',
      drawLines: ['古代の遺跡', '— 最深部'],
      font: '700 22px sans-serif',
    },
    {
      id: 'm_b3',
      box_2d: [425, 785, 575, 945],
      originalText: 'すげえ魔力だ…！俺が引き抜いてやる！',
      thaiText: 'พลังเวทสุดยอดไปเลย!\nฉันจะเป็นคนดึงมันออกมาเอง!',
      category: 'shout',
      isVertical: true,
      shape: 'burst',
      bgColor: '#FFFFFF',
      textColor: '#111111',
      drawLines: ['すげえ', '魔力だ！', '俺が引く！'],
    },
    {
      id: 'm_b4',
      box_2d: [418, 60, 565, 220],
      originalText: '待って！まだ罠があるかもしれないよ！',
      thaiText: 'เดี๋ยวก่อน!\nข้างหน้านั่นอาจจะมี\nกับดักซ่อนอยู่นะ!',
      category: 'dialogue',
      isVertical: true,
      shape: 'oval',
      bgColor: '#FFFFFF',
      textColor: '#111111',
      drawLines: ['待って！', 'まだ罠が', 'あるかも！'],
    },
    {
      id: 'm_b5',
      box_2d: [795, 110, 885, 360],
      originalText: 'ゴゴゴゴッ!!',
      thaiText: 'ครืนนนนน!!',
      category: 'sfx',
      isVertical: false,
      shape: 'sfx',
      bgColor: '#111111',
      textColor: '#FFFFFF',
      drawLines: ['ゴゴゴ!!'],
    },
  ];

  // Build Original (with bubbles + Japanese text)
  const origCanvas = document.createElement('canvas');
  origCanvas.width = w;
  origCanvas.height = h;
  const oCtx = origCanvas.getContext('2d')!;
  oCtx.drawImage(art, 0, 0, w, h);
  for (const s of specs) drawSpeechBubble(oCtx, w, h, s, true);

  // Build Clean Demo Reference (empty bubbles, SFX removed cleanly)
  const cleanCanvas = document.createElement('canvas');
  cleanCanvas.width = w;
  cleanCanvas.height = h;
  const cCtx = cleanCanvas.getContext('2d')!;
  cCtx.drawImage(art, 0, 0, w, h);
  for (const s of specs) drawSpeechBubble(cCtx, w, h, s, false);

  // Build Clean Demo Reference (Keep SFX intact)
  const keepSfxCanvas = document.createElement('canvas');
  keepSfxCanvas.width = w;
  keepSfxCanvas.height = h;
  const kCtx = keepSfxCanvas.getContext('2d')!;
  kCtx.drawImage(art, 0, 0, w, h);
  for (const s of specs) drawSpeechBubble(kCtx, w, h, s, s.shape === 'sfx');

  return {
    id: crypto.randomUUID(),
    name: 'ch01_page_01_manga.png',
    sourceFileName: 'ch01_page_01_manga.png',
    width: w,
    height: h,
    originalUrl: origCanvas.toDataURL('image/png'),
    apiImageDataUrl: createApiImagePayload(origCanvas, 1600, 0.9),
    blocks: [],
    demoBlocks: buildDemoBlocks(specs, w, h),
    demoCleanedUrl: cleanCanvas.toDataURL('image/png'),
    demoCleanedKeepSfxUrl: keepSfxCanvas.toDataURL('image/png'),
    status: 'idle',
    hasDetected: false,
    hasCleaned: false,
    hasTranslated: false,
  };
}

/**
 * Generates a tall Korean webtoon/manhwa long-strip (800x2840) backed by generated
 * artworks in /samples/manhwa_1.jpg and /samples/manhwa_2.jpg. When autoSliceEnabled is on,
 * it automatically slices cleanly into ~1400px pages using our smart gutter slicer!
 */
export async function createSampleManhwaPages(
  autoSliceEnabled: boolean,
  sliceHeight: number
): Promise<MangaPage[]> {
  const [p1, p2] = await Promise.all([
    loadImageElement(manhwaPanel1Url),
    loadImageElement(manhwaPanel2Url),
  ]);

  const w = 800;
  const h1 = 1400;
  const gutter = 80;
  const h2 = 1400;
  const totalH = h1 + gutter + h2; // 2880px (aspect ratio 3.6 -> triggers Auto Long-Strip Slicer!)

  const part1Specs: BubbleSpec[] = [
    {
      id: 'w1_b1',
      box_2d: [65, 80, 175, 480],
      originalText: '대마법탑 — 제7서고',
      thaiText: 'หอคอยมหาเวท — ห้องสมุดชั้นที่ 7',
      category: 'narration',
      isVertical: false,
      shape: 'rect',
      bgColor: '#F8FAFC',
      textColor: '#0F172A',
      drawLines: ['대마법탑 — 제7서고'],
      font: '700 22px sans-serif',
    },
    {
      id: 'w1_b2',
      box_2d: [210, 420, 360, 770],
      originalText: '말도 안 돼… 이 성검의 공명이 깨어났다고?!',
      thaiText: 'เป็นไปไม่ได้…\nคลื่นพลังของดาบศักดิ์สิทธิ์\nตื่นขึ้นแล้วงั้นเหรอ?!',
      category: 'shout',
      isVertical: false,
      shape: 'burst',
      bgColor: '#FFFFFF',
      textColor: '#0F172A',
      drawLines: ['말도 안 돼…', '마력이 깨어났어?!'],
      font: '700 21px sans-serif',
    },
    {
      id: 'w1_b3',
      box_2d: [760, 55, 875, 365],
      originalText: '우우웅—!!',
      thaiText: 'วูบบบบ—!!',
      category: 'sfx',
      isVertical: false,
      shape: 'sfx',
      bgColor: '#0EA5E9',
      textColor: '#E0F2FE',
      drawLines: ['우우웅!!'],
      font: '900 44px sans-serif',
    },
  ];

  const part2Specs: BubbleSpec[] = [
    {
      id: 'w2_b1',
      box_2d: [80, 70, 215, 445],
      originalText: '오래 기다렸군, 카이.',
      thaiText: 'รอนานเลยนะ ไค',
      category: 'dialogue',
      isVertical: false,
      shape: 'oval',
      bgColor: '#FFFFFF',
      textColor: '#111827',
      drawLines: ['오래 기다렸군,', '카이.'],
      font: '700 22px sans-serif',
    },
    {
      id: 'w2_b2',
      box_2d: [725, 370, 885, 760],
      originalText: '이제 마왕의 군단을 끝낼 시간이다.',
      thaiText: 'ได้เวลาปิดฉาก\nกองทัพจอมมารแล้ว',
      category: 'dialogue',
      isVertical: false,
      shape: 'oval',
      bgColor: '#FFFFFF',
      textColor: '#111827',
      drawLines: ['이제 마왕의 군단을', '끝낼 시간이다.'],
      font: '700 21px sans-serif',
    },
  ];

  const composeStrip = (mode: 'original' | 'clean_all' | 'keep_sfx') => {
    const strip = document.createElement('canvas');
    strip.width = w;
    strip.height = totalH;
    const ctx = strip.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, totalH);

    const shouldDrawText = (s: BubbleSpec) =>
      mode === 'original' || (mode === 'keep_sfx' && s.shape === 'sfx');

    // Panel 1
    ctx.drawImage(p1, 0, 0, w, h1);
    for (const s of part1Specs) drawSpeechBubble(ctx, w, h1, s, shouldDrawText(s));

    // Clean white webtoon gutter (ideal smart-slice row)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, h1, w, gutter);

    // Panel 2
    ctx.save();
    ctx.translate(0, h1 + gutter);
    ctx.drawImage(p2, 0, 0, w, h2);
    for (const s of part2Specs) drawSpeechBubble(ctx, w, h2, s, shouldDrawText(s));
    ctx.restore();

    return strip;
  };

  const origStrip = composeStrip('original');
  const cleanStrip = composeStrip('clean_all');
  const keepSfxStrip = composeStrip('keep_sfx');

  if (autoSliceEnabled) {
    const origSlices = sliceTallCanvas(origStrip, 'manhwa_ep01_longstrip.png', sliceHeight);
    const cleanSlices = sliceTallCanvas(cleanStrip, 'manhwa_ep01_longstrip.png', sliceHeight);
    const keepSfxSlices = sliceTallCanvas(keepSfxStrip, 'manhwa_ep01_longstrip.png', sliceHeight);

    return origSlices.map((s, idx) => {
      const demoBlocks =
        idx === 0
          ? buildDemoBlocks(part1Specs, s.width, s.height)
          : idx === 1
          ? buildDemoBlocks(part2Specs, s.width, s.height)
          : [];

      return {
        id: crypto.randomUUID(),
        name: s.name,
        sourceFileName: 'manhwa_ep01_longstrip.png',
        sliceIndex: s.sliceIndex,
        sliceTotal: s.sliceTotal,
        width: s.width,
        height: s.height,
        originalUrl: s.originalUrl,
        apiImageDataUrl: s.apiImageDataUrl,
        blocks: [],
        demoBlocks,
        demoCleanedUrl: cleanSlices[idx]?.originalUrl,
        demoCleanedKeepSfxUrl: keepSfxSlices[idx]?.originalUrl,
        status: 'idle',
        hasDetected: false,
        hasCleaned: false,
        hasTranslated: false,
        isTallOriginal: false,
      };
    });
  }

  return [
    {
      id: crypto.randomUUID(),
      name: 'manhwa_ep01_longstrip.png',
      sourceFileName: 'manhwa_ep01_longstrip.png',
      width: w,
      height: totalH,
      originalUrl: origStrip.toDataURL('image/png'),
      apiImageDataUrl: createApiImagePayload(origStrip, 1600, 0.9),
      blocks: [],
      demoBlocks: [
        ...buildDemoBlocks(part1Specs, w, h1),
        ...buildDemoBlocks(part2Specs, w, h2).map((b) => ({
          ...b,
          y: b.y + h1 + gutter,
          box_2d: [
            Math.round(((b.box_2d[0] / 1000) * h2 + h1 + gutter) * 1000 / totalH),
            b.box_2d[1],
            Math.round(((b.box_2d[2] / 1000) * h2 + h1 + gutter) * 1000 / totalH),
            b.box_2d[3],
          ] as [number, number, number, number],
        })),
      ],
      demoCleanedUrl: cleanStrip.toDataURL('image/png'),
      demoCleanedKeepSfxUrl: keepSfxStrip.toDataURL('image/png'),
      status: 'idle',
      hasDetected: false,
      hasCleaned: false,
      hasTranslated: false,
      isTallOriginal: true,
    },
  ];
}
