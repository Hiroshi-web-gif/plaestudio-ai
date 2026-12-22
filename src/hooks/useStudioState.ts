import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BlockStyle,
  GlossaryEntry,
  HealingBrushMode,
  LayerVisibility,
  MangaPage,
  PipelineProgress,
  RightTab,
  StudioSettings,
  TextBlock,
  ToastMessage,
} from '../types/studio';
import { DEFAULT_GLOSSARY, DEFAULT_SETTINGS } from '../types/studio';
import {
  checkServerApiKeyStatus,
  formatGeminiErrorInThai,
  isAbortError,
  isDailyOrZeroQuotaError,
  parseApiKeyPool,
  runCleanPageWithAI,
  runDetectAndTranslatePage,
  runDetectTextBlocks,
  runTranslatePagesBatch,
} from '../services/geminiService';
import type { QuotaExecutionContext } from '../services/geminiService';
import {
  exportAllPagesPdf,
  exportBatchPsdZip,
  exportBatchZip,
  exportCurrentPage,
  exportCurrentPagePsd,
  exportStitchedManhwaPng,
} from '../utils/exporter';
import {
  applyHealingBrushStroke,
  cleanPageLocally,
  createApiImagePayload,
  dataUrlToBase64AndMime,
  ingestFilesAndZips,
  loadImageElement,
  recleanSingleBlockLocally,
  sliceExistingPage,
} from '../utils/imageProcessing';
import { detectTextRegionsLocally } from '../utils/localTextDetector';
import { createSampleMangaPage, createSampleManhwaPages } from '../utils/sampleGenerator';
import {
  autoFitBlockFontSize,
  buildDefaultBlockStyle,
  isDarkColor,
  rawBlockToTextBlock,
} from '../utils/thaiTypography';

const SETTINGS_STORAGE_KEY = 'plaestudio_settings_v1';
const QUOTA_SHIELD_MIGRATION_KEY = 'plaestudio_quota_shield_v2';
const GLOSSARY_STORAGE_KEY = 'plaestudio_glossary_v1';
const MAX_HISTORY_PER_PAGE = 40;
const TRANSLATION_BATCH_SIZE = 12;

interface HistoryStack {
  past: TextBlock[][];
  future: TextBlock[][];
}

function loadSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    const merged: StudioSettings = raw
      ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StudioSettings>) }
      : { ...DEFAULT_SETTINGS };

    // One-time migration: switch existing users to 0-quota local cleaning & high-quota 2.5-flash
    if (!localStorage.getItem(QUOTA_SHIELD_MIGRATION_KEY)) {
      localStorage.setItem(QUOTA_SHIELD_MIGRATION_KEY, '1');
      merged.cleaningMode = 'local';
      if (merged.textModel === 'gemini-helium') {
        merged.textModel = 'gemini-2.5-flash';
      }
      merged.autoWaitQuota = true;
      merged.singlePassAutoAll = true;
    }

    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadGlossary(): GlossaryEntry[] {
  try {
    const raw = localStorage.getItem(GLOSSARY_STORAGE_KEY);
    if (!raw) return DEFAULT_GLOSSARY;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GlossaryEntry[]) : DEFAULT_GLOSSARY;
  } catch {
    return DEFAULT_GLOSSARY;
  }
}

function cloneBlocks(blocks: TextBlock[]): TextBlock[] {
  return blocks.map((b) => ({
    ...b,
    box_2d: [...b.box_2d] as [number, number, number, number],
    style: { ...b.style },
  }));
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function useStudioState() {
  const [pages, setPages] = useState<MangaPage[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<RightTab>('script');
  const [settings, setSettings] = useState<StudioSettings>(loadSettings);
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(loadGlossary);
  const [hasServerKey, setHasServerKey] = useState(false);

  const [layers, setLayers] = useState<LayerVisibility>({
    original: true,
    cleaned: true,
    text: true,
    guides: false,
  });

  const [progress, setProgress] = useState<PipelineProgress>({
    active: false,
    stepLabel: '',
    current: 0,
    total: 0,
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const historyMapRef = useRef<Map<string, HistoryStack>>(new Map());
  const [, bumpHistoryTick] = useState(0);

  // Keep fresh refs for async batch pipelines
  const pagesRef = useRef<MangaPage[]>(pages);
  pagesRef.current = pages;
  const settingsRef = useRef<StudioSettings>(settings);
  settingsRef.current = settings;
  const glossaryRef = useRef<GlossaryEntry[]>(glossary);
  glossaryRef.current = glossary;
  const hasServerKeyRef = useRef<boolean>(hasServerKey);
  hasServerKeyRef.current = hasServerKey;

  // Check if Vite server proxy has GEMINI_API_KEY configured
  useEffect(() => {
    checkServerApiKeyStatus().then(setHasServerKey);
  }, []);

  // Persist settings & glossary
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota issues
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(GLOSSARY_STORAGE_KEY, JSON.stringify(glossary));
    } catch {
      // ignore quota issues
    }
  }, [glossary]);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) ?? null,
    [pages, activePageId]
  );

  const apiKeyPool = useMemo(
    () => parseApiKeyPool(settings.apiKey, settings.extraApiKeys),
    [settings.apiKey, settings.extraApiKeys]
  );
  const hasApiKey = apiKeyPool.length > 0 || hasServerKey;
  const apiKeyCount = apiKeyPool.length + (hasServerKey && apiKeyPool.length === 0 ? 1 : 0);

  const abortRef = useRef<AbortController | null>(null);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>, autoDismissMs = 5000) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-4), { ...toast, id }]);
      if (autoDismissMs > 0 && toast.type !== 'error') {
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, autoDismissMs);
      }
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateLayers = useCallback((patch: Partial<LayerVisibility>) => {
    setLayers((prev) => ({ ...prev, ...patch }));
  }, []);

  const patchPage = useCallback((pageId: string, updater: (p: MangaPage) => MangaPage) => {
    const nextPages = pagesRef.current.map((p) => (p.id === pageId ? updater(p) : p));
    pagesRef.current = nextPages;
    setPages(nextPages);
  }, []);

  // Per-page Undo / Redo helpers
  const ensureHistory = (pageId: string): HistoryStack => {
    let stack = historyMapRef.current.get(pageId);
    if (!stack) {
      stack = { past: [], future: [] };
      historyMapRef.current.set(pageId, stack);
    }
    return stack;
  };

  const commitHistorySnapshot = useCallback((targetPageId?: string) => {
    const pid = targetPageId ?? activePageId;
    if (!pid) return;
    const target = pagesRef.current.find((p) => p.id === pid);
    if (!target) return;
    const stack = ensureHistory(pid);
    stack.past.push(cloneBlocks(target.blocks));
    if (stack.past.length > MAX_HISTORY_PER_PAGE) {
      stack.past.shift();
    }
    stack.future = [];
    bumpHistoryTick((n) => n + 1);
  }, [activePageId]);

  const canUndo = activePageId
    ? (historyMapRef.current.get(activePageId)?.past.length ?? 0) > 0
    : false;
  const canRedo = activePageId
    ? (historyMapRef.current.get(activePageId)?.future.length ?? 0) > 0
    : false;

  const undo = useCallback(() => {
    if (!activePageId) return;
    const stack = historyMapRef.current.get(activePageId);
    const current = pagesRef.current.find((p) => p.id === activePageId);
    if (!stack || !current || stack.past.length === 0) return;
    const prevBlocks = stack.past.pop()!;
    stack.future.push(cloneBlocks(current.blocks));
    patchPage(activePageId, (p) => ({ ...p, blocks: prevBlocks }));
    bumpHistoryTick((n) => n + 1);
  }, [activePageId, patchPage]);

  const redo = useCallback(() => {
    if (!activePageId) return;
    const stack = historyMapRef.current.get(activePageId);
    const current = pagesRef.current.find((p) => p.id === activePageId);
    if (!stack || !current || stack.future.length === 0) return;
    const nextBlocks = stack.future.pop()!;
    stack.past.push(cloneBlocks(current.blocks));
    patchPage(activePageId, (p) => ({ ...p, blocks: nextBlocks }));
    bumpHistoryTick((n) => n + 1);
  }, [activePageId, patchPage]);

  // Select block (also updates active page selection cleanly)
  const selectPage = useCallback((pageId: string) => {
    setActivePageId(pageId);
    setSelectedBlockId(null);
  }, []);

  // Upload & Preprocess (Step 1)
  const handleUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      try {
        setProgress({
          active: true,
          stepLabel: 'กำลังเตรียมไฟล์ภาพ...',
          current: 0,
          total: files.length,
        });
        const { pages: newPages, slicedCount, zipCount, pdfCount } = await ingestFilesAndZips(files, {
          autoSliceEnabled: settingsRef.current.autoSliceEnabled,
          sliceHeight: settingsRef.current.sliceHeight,
          onProgress: (detail) =>
            setProgress((prev) => ({ ...prev, detail, current: Math.min(prev.total, prev.current + 1) })),
        });

        if (newPages.length === 0) {
          pushToast({
            type: 'warning',
            title: 'ไม่พบไฟล์รูปภาพที่รองรับ',
            message: 'กรุณาอัปโหลดไฟล์ JPG, PNG, WEBP, .PDF หรือ .ZIP ที่บรรจุรูปภาพ',
          });
          return;
        }

        setPages((prev) => [...prev, ...newPages]);
        setActivePageId((curr) => curr ?? newPages[0].id);

        const extras: string[] = [];
        if (pdfCount > 0) extras.push(`แปลง ${pdfCount} PDF`);
        if (zipCount > 0) extras.push(`แตก ${zipCount} ZIP`);
        if (slicedCount > 0) extras.push(`ตัดภาพยาวอัตโนมัติ ${slicedCount} ไฟล์`);

        pushToast({
          type: 'success',
          title: `เพิ่มสำเร็จ ${newPages.length} หน้า`,
          message: extras.length > 0 ? extras.join(' • ') : 'เรียงลำดับชื่อไฟล์อัตโนมัติแล้ว',
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'อัปโหลดไฟล์ไม่สำเร็จ',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      }
    },
    [pushToast]
  );

  // Sample loaders
  const loadSampleManga = useCallback(async () => {
    try {
      setProgress({ active: true, stepLabel: 'กำลังสร้างหน้าตัวอย่างมังงะ...', current: 1, total: 1 });
      const sample = await createSampleMangaPage();
      setPages((prev) => [...prev, sample]);
      setActivePageId(sample.id);
      setSelectedBlockId(null);
      updateSettings({ readingDirection: 'rtl', sourceLanguage: 'ja', tonePreset: 'fantasy' });
      pushToast({
        type: 'success',
        title: 'โหลดตัวอย่างมังงะญี่ปุ่น (R→L) แล้ว',
        message: 'กด "แปลครบจบในคลิกเดียว" เพื่อทดสอบการทำงานทั้ง 5 ขั้นตอนได้ทันที',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'โหลดตัวอย่างไม่สำเร็จ',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    }
  }, [pushToast, updateSettings]);

  const loadSampleManhwa = useCallback(async () => {
    try {
      setProgress({
        active: true,
        stepLabel: 'กำลังสร้างตัวอย่างมังฮวาภาพยาว (800×2880)...',
        current: 1,
        total: 1,
      });
      const sliced = await createSampleManhwaPages(
        settingsRef.current.autoSliceEnabled,
        settingsRef.current.sliceHeight
      );
      setPages((prev) => [...prev, ...sliced]);
      setActivePageId(sliced[0].id);
      setSelectedBlockId(null);
      updateSettings({ readingDirection: 'ltr', sourceLanguage: 'ko', tonePreset: 'fantasy' });
      pushToast({
        type: 'success',
        title:
          sliced.length > 1
            ? `ตัดภาพมังฮวายาวอัตโนมัติเป็น ${sliced.length} หน้าแล้ว!`
            : 'โหลดตัวอย่างมังฮวาภาพยาวแล้ว',
        message:
          sliced.length > 1
            ? `ระบบตรวจจับอัตราส่วนแนวตั้งและตัดตามช่องว่างเฟรม (~${settingsRef.current.sliceHeight}px)`
            : 'คุณสามารถกดปุ่มกรรไกรด้านซ้ายเพื่อตัดภาพเป็นท่อนได้ภายหลัง',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'โหลดตัวอย่างมังฮวาไม่สำเร็จ',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    }
  }, [pushToast, updateSettings]);

  // Page reordering, deleting, manual slicing
  const movePage = useCallback((index: number, delta: -1 | 1) => {
    setPages((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }, []);

  const deletePage = useCallback((pageId: string) => {
    historyMapRef.current.delete(pageId);
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      const next = prev.filter((p) => p.id !== pageId);
      setActivePageId((curr) => {
        if (curr !== pageId) return curr;
        if (next.length === 0) return null;
        return next[Math.min(idx, next.length - 1)].id;
      });
      return next;
    });
    setSelectedBlockId(null);
  }, []);

  const slicePageManually = useCallback(
    async (pageId: string) => {
      const target = pagesRef.current.find((p) => p.id === pageId);
      if (!target) return;
      try {
        setProgress({
          active: true,
          stepLabel: 'กำลังตัดภาพยาว...',
          current: 1,
          total: 1,
          detail: target.name,
        });
        const slices = await sliceExistingPage(target, settingsRef.current.sliceHeight);
        if (slices.length <= 1) {
          pushToast({
            type: 'info',
            title: 'ภาพนี้สั้นพอแล้ว',
            message: 'ไม่จำเป็นต้องตัดเพิ่ม',
          });
          return;
        }
        setPages((prev) => {
          const idx = prev.findIndex((p) => p.id === pageId);
          if (idx === -1) return prev;
          const next = [...prev];
          next.splice(idx, 1, ...slices);
          return next;
        });
        setActivePageId(slices[0].id);
        pushToast({
          type: 'success',
          title: `ตัดภาพสำเร็จ ${slices.length} ท่อน`,
          message: `ตัดที่ความสูง ~${settingsRef.current.sliceHeight}px โดยคงความคมชัดเดิม`,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'ตัดภาพไม่สำเร็จ',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      }
    },
    [pushToast]
  );

  // Text block mutations
  const updateBlock = useCallback(
    (blockId: string, patch: Partial<TextBlock>, commitHistory = false) => {
      if (!activePageId) return;
      if (commitHistory) commitHistorySnapshot(activePageId);
      patchPage(activePageId, (p) => ({
        ...p,
        blocks: p.blocks.map((b) => {
          if (b.id !== blockId) return b;
          const next: TextBlock = { ...b, ...patch };
          // Auto-enable readable stroke when switched to floating text without bubble
          if (patch.hasBubble === false && b.hasBubble !== false && next.style.strokeWidth === 0) {
            const darkText = isDarkColor(next.style.color || '#111111');
            next.style = {
              ...next.style,
              strokeWidth: 3.5,
              strokeColor: darkText ? '#FFFFFF' : '#000000',
            };
          }
          return next;
        }),
      }));
    },
    [activePageId, commitHistorySnapshot, patchPage]
  );

  const updateBlockStyle = useCallback(
    (blockId: string, stylePatch: Partial<BlockStyle>) => {
      if (!activePageId) return;
      commitHistorySnapshot(activePageId);
      patchPage(activePageId, (p) => ({
        ...p,
        blocks: p.blocks.map((b) =>
          b.id === blockId ? { ...b, style: { ...b.style, ...stylePatch } } : b
        ),
      }));
    },
    [activePageId, commitHistorySnapshot, patchPage]
  );

  const applyStyleToAllInPage = useCallback(
    (sourceBlock: TextBlock) => {
      if (!activePageId) return;
      commitHistorySnapshot(activePageId);
      patchPage(activePageId, (p) => ({
        ...p,
        blocks: p.blocks.map((b) => {
          const mergedStyle: BlockStyle = {
            ...sourceBlock.style,
            rotation: b.category === 'sfx' ? b.style.rotation : sourceBlock.style.rotation,
          };
          const fitted = autoFitBlockFontSize({ ...b, style: mergedStyle });
          return {
            ...b,
            style: { ...mergedStyle, fontSize: fitted },
          };
        }),
      }));
      pushToast({
        type: 'success',
        title: 'ใช้สไตล์กับทุกกล่องในหน้านี้แล้ว',
        message: `ปรับใช้ฟอนต์ ${sourceBlock.style.fontFamily} และคำนวณขนาด Auto-Fit เรียบร้อย`,
      });
    },
    [activePageId, commitHistorySnapshot, patchPage, pushToast]
  );

  const autoFitBlock = useCallback(
    (blockId: string) => {
      if (!activePageId) return;
      const page = pagesRef.current.find((p) => p.id === activePageId);
      const block = page?.blocks.find((b) => b.id === blockId);
      if (!block) return;
      const size = autoFitBlockFontSize(block);
      updateBlockStyle(blockId, { fontSize: size });
    },
    [activePageId, updateBlockStyle]
  );

  const autoFitAllInPage = useCallback(() => {
    if (!activePageId) return;
    commitHistorySnapshot(activePageId);
    patchPage(activePageId, (p) => ({
      ...p,
      blocks: p.blocks.map((b) => ({
        ...b,
        style: { ...b.style, fontSize: autoFitBlockFontSize(b) },
      })),
    }));
    pushToast({
      type: 'success',
      title: 'Auto-Fit ทั้งหน้าเรียบร้อย',
    });
  }, [activePageId, commitHistorySnapshot, patchPage, pushToast]);

  const addTextBlock = useCallback(() => {
    if (!activePageId) return;
    const page = pagesRef.current.find((p) => p.id === activePageId);
    if (!page) return;
    commitHistorySnapshot(activePageId);
    const w = Math.round(Math.min(260, page.width * 0.34));
    const h = Math.round(Math.min(120, page.height * 0.12));
    const x = Math.round((page.width - w) / 2);
    const y = Math.round((page.height - h) / 2);
    const newBlock: TextBlock = {
      id: `manual_${crypto.randomUUID().slice(0, 6)}`,
      box_2d: [
        Math.round((y / page.height) * 1000),
        Math.round((x / page.width) * 1000),
        Math.round(((y + h) / page.height) * 1000),
        Math.round(((x + w) / page.width) * 1000),
      ],
      originalText: '',
      translatedText: 'พิมพ์ข้อความภาษาไทย',
      category: 'dialogue',
      textColor: '#111111',
      bgColor: '#FFFFFF',
      isVertical: false,
      x,
      y,
      width: w,
      height: h,
      style: {
        ...buildDefaultBlockStyle(
          { category: 'dialogue', textColor: '#111111', bgColor: '#FFFFFF' },
          page.width
        ),
        bgPatchEnabled: true,
      },
    };
    patchPage(activePageId, (p) => ({
      ...p,
      blocks: [...p.blocks, newBlock],
    }));
    setSelectedBlockId(newBlock.id);
    setRightTab('style');
  }, [activePageId, commitHistorySnapshot, patchPage]);

  const duplicateBlock = useCallback(
    (blockId: string) => {
      if (!activePageId) return;
      const page = pagesRef.current.find((p) => p.id === activePageId);
      const src = page?.blocks.find((b) => b.id === blockId);
      if (!src || !page) return;
      commitHistorySnapshot(activePageId);
      const copy: TextBlock = {
        ...src,
        id: `copy_${crypto.randomUUID().slice(0, 6)}`,
        x: Math.min(page.width - src.width, src.x + 24),
        y: Math.min(page.height - src.height, src.y + 24),
        box_2d: [...src.box_2d] as [number, number, number, number],
        style: { ...src.style },
      };
      patchPage(activePageId, (p) => ({ ...p, blocks: [...p.blocks, copy] }));
      setSelectedBlockId(copy.id);
    },
    [activePageId, commitHistorySnapshot, patchPage]
  );

  const deleteBlock = useCallback(
    (blockId: string) => {
      if (!activePageId) return;
      commitHistorySnapshot(activePageId);
      patchPage(activePageId, (p) => ({
        ...p,
        blocks: p.blocks.filter((b) => b.id !== blockId),
      }));
      setSelectedBlockId((curr) => (curr === blockId ? null : curr));
    },
    [activePageId, commitHistorySnapshot, patchPage]
  );

  // Glossary mutations
  const addGlossaryEntry = useCallback((source: string, target: string, note?: string) => {
    setGlossary((prev) => [{ id: crypto.randomUUID(), source, target, note }, ...prev]);
  }, []);

  const updateGlossaryEntry = useCallback((id: string, patch: Partial<GlossaryEntry>) => {
    setGlossary((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  }, []);

  const deleteGlossaryEntry = useCallback((id: string) => {
    setGlossary((prev) => prev.filter((g) => g.id !== id));
  }, []);

  // Ensure downscaled API image payload exists
  const getApiImagePayload = async (page: MangaPage): Promise<{ base64: string; mimeType: string }> => {
    let apiDataUrl = page.apiImageDataUrl;
    if (!apiDataUrl) {
      const img = await loadImageElement(page.originalUrl);
      apiDataUrl = createApiImagePayload(img, 1600, 0.9);
      patchPage(page.id, (p) => ({ ...p, apiImageDataUrl: apiDataUrl }));
    }
    return dataUrlToBase64AndMime(apiDataUrl);
  };

  const buildQuotaCtx = useCallback(
    (s: StudioSettings, signal?: AbortSignal): QuotaExecutionContext => ({
      apiKeys: parseApiKeyPool(s.apiKey, s.extraApiKeys),
      hasServerKey: hasServerKeyRef.current,
      autoWait: s.autoWaitQuota,
      signal,
      onCooldownTick: (sec) => {
        setProgress((prev) => ({
          ...prev,
          cooldownSeconds: sec,
          detail: `⏳ โควต้ารายนาทีเต็มชั่วคราว — รอรีเซ็ตอัตโนมัติใน ${sec} วินาที แล้วทำต่อทันที...`,
        }));
      },
    }),
    []
  );

  const cancelPipeline = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    pushToast({
      type: 'info',
      title: 'หยุดการทำงานชั่วคราวแล้ว',
      message: 'หน้าที่ประมวลผลเสร็จแล้วถูกบันทึกไว้ครบถ้วน สามารถกดทำต่อได้ทันที',
    });
  }, [pushToast]);

  // === STEP 2A: OCR + Bounding Boxes (with Quota-Shield & Local Fallback) ===
  const detectPages = useCallback(
    async (targetIds?: string[]) => {
      const targets = targetIds
        ? pagesRef.current.filter((p) => targetIds.includes(p.id))
        : pagesRef.current;
      if (targets.length === 0) return;

      const s = settingsRef.current;
      const keyPool = parseApiKeyPool(s.apiKey, s.extraApiKeys);
      const liveApi = keyPool.length > 0 || hasServerKeyRef.current;
      let successCount = 0;
      let localFallbackCount = 0;
      let lastUsedModel: string = s.textModel;

      const controller = new AbortController();
      abortRef.current = controller;
      const quotaCtx = buildQuotaCtx(s, controller.signal);

      setProgress({
        active: true,
        stepLabel: liveApi
          ? '1/3 กำลังตรวจจับข้อความ OCR (Quota-Shield)...'
          : '1/3 กำลังตรวจจับกรอบบอลลูนแบบ Local (ไม่ใช้โควต้า)...',
        current: 0,
        total: targets.length,
      });

      try {
        for (let i = 0; i < targets.length; i++) {
          if (controller.signal.aborted) break;
          const page = targets[i];
          setProgress((prev) => ({
            ...prev,
            current: i + 1,
            detail: page.name,
            cooldownSeconds: undefined,
          }));
          patchPage(page.id, (p) => ({ ...p, status: 'processing', errorMessage: undefined }));

          try {
            if (!liveApi) {
              if (page.demoBlocks && page.demoBlocks.length > 0) {
                await delay(420);
                const filteredDemo =
                  s.cleaningScope === 'keep_sfx'
                    ? page.demoBlocks.filter((b) => b.category !== 'sfx')
                    : page.demoBlocks;
                const detectedOnly = filteredDemo.map((b) => ({
                  ...cloneBlocks([b])[0],
                  translatedText: '',
                }));
                patchPage(page.id, (p) => ({
                  ...p,
                  blocks: detectedOnly,
                  hasDetected: true,
                  status: p.hasTranslated ? 'translated' : p.hasCleaned ? 'cleaned' : 'detected',
                }));
                successCount++;
                continue;
              }
              const localRaw = await detectTextRegionsLocally(
                page.originalUrl,
                s.readingDirection,
                s.cleaningScope !== 'keep_sfx'
              );
              const textBlocks = localRaw.map((raw) =>
                rawBlockToTextBlock(raw, page.width, page.height)
              );
              patchPage(page.id, (p) => ({
                ...p,
                blocks: textBlocks,
                hasDetected: true,
                status: p.hasCleaned ? 'cleaned' : 'detected',
                hasTranslated: false,
              }));
              successCount++;
              localFallbackCount++;
              continue;
            }

            const { base64, mimeType } = await getApiImagePayload(page);
            try {
              const result = await runDetectTextBlocks(
                {
                  imageBase64: base64,
                  mimeType,
                  readingDirection: s.readingDirection,
                  sourceLanguage: s.sourceLanguage,
                  includeSfx: s.cleaningScope !== 'keep_sfx',
                  model: s.textModel,
                },
                quotaCtx
              );
              lastUsedModel = result.usedModel;
              const textBlocks = result.blocks.map((raw) =>
                rawBlockToTextBlock(raw, page.width, page.height)
              );
              patchPage(page.id, (p) => ({
                ...p,
                blocks: textBlocks,
                hasDetected: true,
                status: p.hasCleaned ? 'cleaned' : 'detected',
                hasTranslated: false,
              }));
              successCount++;
            } catch (apiErr) {
              if (isAbortError(apiErr)) throw apiErr;
              if (isDailyOrZeroQuotaError(apiErr)) {
                const localRaw = await detectTextRegionsLocally(
                  page.originalUrl,
                  s.readingDirection,
                  s.cleaningScope !== 'keep_sfx'
                );
                if (localRaw.length > 0) {
                  const textBlocks = localRaw.map((raw) =>
                    rawBlockToTextBlock(raw, page.width, page.height)
                  );
                  patchPage(page.id, (p) => ({
                    ...p,
                    blocks: textBlocks,
                    hasDetected: true,
                    status: p.hasCleaned ? 'cleaned' : 'detected',
                    hasTranslated: false,
                  }));
                  successCount++;
                  localFallbackCount++;
                  continue;
                }
              }
              throw apiErr;
            }
          } catch (err) {
            if (isAbortError(err)) {
              patchPage(page.id, (p) => ({
                ...p,
                status: p.hasTranslated ? 'translated' : p.hasCleaned ? 'cleaned' : p.hasDetected ? 'detected' : 'idle',
              }));
              break;
            }
            const msg = formatGeminiErrorInThai(err);
            patchPage(page.id, (p) => ({
              ...p,
              status: 'error',
              errorMessage: msg,
              failedStep: 'detect',
            }));
            pushToast({
              type: 'error',
              title: `ดึงข้อความไม่สำเร็จ: ${page.name}`,
              message: msg,
              retryAction: { label: 'ลองใหม่', pageId: page.id, step: 'detect' },
            });
          }
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      }

      if (successCount > 0 && !controller.signal.aborted) {
        if (localFallbackCount > 0) {
          pushToast({
            type: 'warning',
            title: `ตรวจจับกรอบบอลลูนสำเร็จ ${successCount}/${targets.length} หน้า`,
            message: liveApi
              ? `สลับใช้ตัวจับกรอบ Local (0 โควต้า) ${localFallbackCount} หน้าเนื่องจากโควต้ารายวันเต็ม — สามารถพิมพ์แปลและคลีนภาพได้ทันที`
              : 'ใช้โหมดจับกรอบ Local (0 โควต้า) — ใส่ Gemini API Key ฟรีในตั้งค่าเพื่อใช้ AI อ่านตัวอักษรและแปลไทยอัตโนมัติ',
          });
        } else {
          pushToast({
            type: 'success',
            title: `ตรวจจับข้อความสำเร็จ ${successCount}/${targets.length} หน้า`,
            message: liveApi ? `ใช้โมเดล ${lastUsedModel}` : 'โหมดสาธิต (ใส่ API Key เพื่อใช้ Gemini Live)',
          });
        }
      }
    },
    [buildQuotaCtx, patchPage, pushToast]
  );

  // === STEP 2B: Image Cleaning (AI Redraw / Local Clean) ===
  const cleanPages = useCallback(
    async (targetIds?: string[]) => {
      const targets = targetIds
        ? pagesRef.current.filter((p) => targetIds.includes(p.id))
        : pagesRef.current;
      if (targets.length === 0) return;

      const s = settingsRef.current;
      const liveApi = Boolean(s.apiKey.trim()) || hasServerKeyRef.current;
      let successCount = 0;

      const scopeLabel = s.cleaningScope === 'keep_sfx' ? 'คง SFX ไว้' : 'ลบทั้งหมด + SFX';
      const modeText =
        s.cleaningMode === 'local'
          ? `คลีนไว Local • ${scopeLabel}`
          : liveApi
          ? `AI วาดพื้นหลัง (${s.imageModel}) • ${scopeLabel}`
          : `โหมดสาธิตคลีนภาพ • ${scopeLabel}`;

      setProgress({
        active: true,
        stepLabel: `2/3 กำลังคลีนภาพ: ${modeText}...`,
        current: 0,
        total: targets.length,
      });

      for (let i = 0; i < targets.length; i++) {
        const page = pagesRef.current.find((p) => p.id === targets[i].id) ?? targets[i];
        setProgress((prev) => ({ ...prev, current: i + 1, detail: page.name }));
        patchPage(page.id, (p) => ({ ...p, status: 'processing', errorMessage: undefined }));

        try {
          if (s.cleaningMode === 'local') {
            if (page.blocks.length === 0) {
              throw new Error('กรุณากด "1. ดึงข้อความ" ก่อนใช้โหมดคลีนไว Local Clean');
            }
            const classifiedMap = new Map<string, { hasBubble: boolean; hasOutline: boolean }>();
            const cleanedUrl = await cleanPageLocally(
              page.originalUrl,
              page.blocks,
              s.cleaningScope,
              {
                onBlockProgress: (bCur, bTotal, isFloating) => {
                  setProgress((prev) => ({
                    ...prev,
                    detail: `${page.name} • กล่อง ${bCur}/${bTotal} (${
                      isFloating ? 'Patch Inpaint' : 'Bubble Fill'
                    })`,
                  }));
                },
                onClassify: (blockId, hasBubble, hasOutline) => {
                  classifiedMap.set(blockId, { hasBubble, hasOutline });
                },
              }
            );
            patchPage(page.id, (p) => ({
              ...p,
              blocks:
                classifiedMap.size > 0
                  ? p.blocks.map((b) => {
                      const c = classifiedMap.get(b.id);
                      if (!c) return b;
                      const nextStyle =
                        !c.hasBubble && b.style.strokeWidth === 0
                          ? {
                              ...b.style,
                              strokeWidth: 3.5,
                              strokeColor: isDarkColor(b.style.color || '#111111')
                                ? '#FFFFFF'
                                : '#000000',
                            }
                          : b.style;
                      return {
                        ...b,
                        hasBubble: c.hasBubble,
                        hasOutline: c.hasOutline,
                        style: nextStyle,
                      };
                    })
                  : p.blocks,
              cleanedUrl,
              cleanedMode: 'local',
              hasCleaned: true,
              status: p.hasTranslated ? 'translated' : 'cleaned',
            }));
            successCount++;
            continue;
          }

          if (!liveApi) {
            const demoTarget =
              s.cleaningScope === 'keep_sfx'
                ? page.demoCleanedKeepSfxUrl ?? page.demoCleanedUrl
                : page.demoCleanedUrl;
            if (demoTarget) {
              await delay(550);
              patchPage(page.id, (p) => ({
                ...p,
                cleanedUrl: demoTarget,
                cleanedMode: 'ai',
                hasCleaned: true,
                status: p.hasTranslated ? 'translated' : 'cleaned',
              }));
              successCount++;
              continue;
            }
            // Fallback gracefully to local clean if blocks exist
            if (page.blocks.length > 0) {
              const cleanedUrl = await cleanPageLocally(
                page.originalUrl,
                page.blocks,
                s.cleaningScope
              );
              patchPage(page.id, (p) => ({
                ...p,
                cleanedUrl,
                cleanedMode: 'local',
                hasCleaned: true,
                status: p.hasTranslated ? 'translated' : 'cleaned',
              }));
              successCount++;
              continue;
            }
            throw new Error('กรุณาใส่ Gemini API Key เพื่อใช้ Nano Banana คลีนภาพ หรือสลับเป็นโหมด "คลีนไว Local"');
          }

          const { base64, mimeType } = await getApiImagePayload(page);
          try {
            const result = await runCleanPageWithAI(
              {
                imageBase64: base64,
                mimeType,
                cleaningScope: s.cleaningScope,
                model: s.imageModel,
              },
              buildQuotaCtx(s)
            );
            patchPage(page.id, (p) => ({
              ...p,
              cleanedUrl: result.imageDataUrl,
              cleanedMode: 'ai',
              hasCleaned: true,
              status: p.hasTranslated ? 'translated' : 'cleaned',
            }));
            successCount++;
          } catch (aiErr) {
            const rawErr = String(aiErr instanceof Error ? aiErr.message : aiErr).toLowerCase();
            const isQuotaOrOverload =
              rawErr.includes('429') ||
              rawErr.includes('quota') ||
              rawErr.includes('resource_exhausted') ||
              rawErr.includes('rate limit') ||
              rawErr.includes('503') ||
              rawErr.includes('unavailable') ||
              rawErr.includes('high demand');

            const latestPage = pagesRef.current.find((p) => p.id === page.id) ?? page;
            if (isQuotaOrOverload && latestPage.blocks.length > 0) {
              const cleanedUrl = await cleanPageLocally(
                latestPage.originalUrl,
                latestPage.blocks,
                s.cleaningScope
              );
              patchPage(page.id, (p) => ({
                ...p,
                cleanedUrl,
                cleanedMode: 'local',
                hasCleaned: true,
                status: p.hasTranslated ? 'translated' : 'cleaned',
              }));
              successCount++;
              pushToast({
                type: 'warning',
                title: `สลับใช้คลีนไว (Local) อัตโนมัติ: ${page.name}`,
                message: 'โมเดล AI คลีนภาพติดโควต้า (429) หรือหนาแน่น จึงใช้คลีนไวในเครื่องแทนให้ทันที',
              });
            } else {
              throw aiErr;
            }
          }
        } catch (err) {
          const msg = formatGeminiErrorInThai(err);
          patchPage(page.id, (p) => ({
            ...p,
            status: 'error',
            errorMessage: msg,
            failedStep: 'clean',
          }));
          pushToast({
            type: 'error',
            title: `คลีนภาพไม่สำเร็จ: ${page.name}`,
            message: msg,
            retryAction: { label: 'ลองใหม่', pageId: page.id, step: 'clean' },
          });
        }
      }

      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      if (successCount > 0) {
        updateLayers({ cleaned: true });
        pushToast({
          type: 'success',
          title: `คลีนภาพสำเร็จ ${successCount}/${targets.length} หน้า`,
          message: `โหมด: ${modeText}`,
        });
      }
    },
    [buildQuotaCtx, patchPage, pushToast, updateLayers]
  );

  // === Single-Block Re-Clean (Patch / Diffusion) ===
  const recleanSingleBlock = useCallback(
    async (blockId: string, modeOverride?: 'patch' | 'diffusion') => {
      if (!activePageId) return;
      const page = pagesRef.current.find((p) => p.id === activePageId);
      const block = page?.blocks.find((b) => b.id === blockId);
      if (!page || !block) return;

      const modeLabel =
        (modeOverride ?? (block.hasBubble === false ? 'patch' : 'diffusion')) === 'patch'
          ? 'Content-Aware Patch'
          : 'Diffusion';

      setProgress({
        active: true,
        stepLabel: `กำลังคลีนเฉพาะกล่อง (${modeLabel})...`,
        current: 1,
        total: 1,
        detail: page.name,
      });

      try {
        await new Promise((r) => setTimeout(r, 0));
        const cleanedUrl = await recleanSingleBlockLocally(
          page.originalUrl,
          page.cleanedUrl,
          block,
          modeOverride
        );
        patchPage(page.id, (p) => ({
          ...p,
          cleanedUrl,
          cleanedMode: 'local',
          hasCleaned: true,
          status: p.hasTranslated ? 'translated' : 'cleaned',
        }));
        updateLayers({ cleaned: true });
        pushToast({
          type: 'success',
          title: `คลีนกล่องข้อความใหม่สำเร็จ (${modeLabel})`,
          message: `Halo Expand: ${block.haloExpand ?? (block.hasOutline ? 3 : 2)}px`,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'คลีนเฉพาะกล่องไม่สำเร็จ',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      }
    },
    [activePageId, patchPage, pushToast, updateLayers]
  );

  // === Manual Magic Healing Brush Stroke (Diffusion / Content-Aware Patch) ===
  const applyHealingBrush = useCallback(
    async (points: { x: number; y: number }[], brushSize: number, mode: HealingBrushMode) => {
      if (!activePageId || points.length === 0) return;
      const page = pagesRef.current.find((p) => p.id === activePageId);
      if (!page) return;

      const baseUrl = page.cleanedUrl || page.originalUrl;
      try {
        await new Promise((r) => setTimeout(r, 0));
        const cleanedUrl = await applyHealingBrushStroke(baseUrl, points, brushSize, mode);
        patchPage(page.id, (p) => ({
          ...p,
          cleanedUrl,
          cleanedMode: p.cleanedMode ?? 'local',
          hasCleaned: true,
          status: p.hasTranslated ? 'translated' : 'cleaned',
        }));
        updateLayers({ cleaned: true });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'ซ่อมภาพด้วยแปรงไม่สำเร็จ',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    [activePageId, patchPage, pushToast, updateLayers]
  );

  // === STEP 3: Context-Aware Batch Translation ===
  const translatePages = useCallback(
    async (targetIds?: string[]) => {
      const targets = (
        targetIds
          ? pagesRef.current.filter((p) => targetIds.includes(p.id))
          : pagesRef.current
      ).filter((p) => p.blocks.length > 0);

      if (targets.length === 0) {
        pushToast({
          type: 'warning',
          title: 'ยังไม่มีข้อความให้แปล',
          message: 'กรุณากด "1. ดึงข้อความ" ก่อนเริ่มแปลภาษาไทย',
        });
        return;
      }

      const s = settingsRef.current;
      const g = glossaryRef.current;
      const keyPool = parseApiKeyPool(s.apiKey, s.extraApiKeys);
      const liveApi = keyPool.length > 0 || hasServerKeyRef.current;
      const totalBatches = Math.ceil(targets.length / TRANSLATION_BATCH_SIZE);
      let rollingSummary = '';
      let translatedPageCount = 0;

      const controller = new AbortController();
      abortRef.current = controller;
      const quotaCtx = buildQuotaCtx(s, controller.signal);

      setProgress({
        active: true,
        stepLabel: liveApi
          ? '3/3 กำลังแปลบริบทต่อเนื่องเป็นภาษาไทย (Quota-Shield)...'
          : '3/3 กำลังแปลภาษาไทย (โหมดสาธิต)...',
        current: 0,
        total: totalBatches,
      });

      try {
        for (let bIdx = 0; bIdx < totalBatches; bIdx++) {
          if (controller.signal.aborted) break;
          const batch = targets.slice(
            bIdx * TRANSLATION_BATCH_SIZE,
            (bIdx + 1) * TRANSLATION_BATCH_SIZE
          );
          setProgress((prev) => ({
            ...prev,
            current: bIdx + 1,
            detail: `ชุดที่ ${bIdx + 1}/${totalBatches} (${batch.length} หน้า)`,
            cooldownSeconds: undefined,
          }));

          for (const p of batch) {
            patchPage(p.id, (curr) => ({ ...curr, status: 'processing', errorMessage: undefined }));
          }

          try {
            if (!liveApi) {
              await delay(480);
              let appliedAny = false;
              for (const p of batch) {
                if (p.demoBlocks && p.demoBlocks.length > 0) {
                  appliedAny = true;
                  patchPage(p.id, (curr) => ({
                    ...curr,
                    blocks: curr.blocks.map((blk) => {
                      const demoMatch = p.demoBlocks!.find((d) => d.id === blk.id);
                      const nextText = demoMatch?.translatedText || blk.translatedText || blk.originalText;
                      const fitted = autoFitBlockFontSize(blk, nextText);
                      return {
                        ...blk,
                        translatedText: nextText,
                        style: { ...blk.style, fontSize: fitted },
                      };
                    }),
                    hasTranslated: true,
                    status: 'translated',
                  }));
                  translatedPageCount++;
                }
              }
              if (!appliedAny) {
                throw new Error('กรุณาใส่ Gemini API Key เพื่อแปลข้อความจริงของคุณ');
              }
              continue;
            }

            const result = await runTranslatePagesBatch(
              {
                pages: batch.map((p) => ({
                  pageId: p.id,
                  pageName: p.name,
                  blocks: p.blocks.map((b) => ({
                    id: b.id,
                    category: b.category,
                    originalText: b.originalText,
                    isVertical: b.isVertical,
                  })),
                })),
                sourceLanguage: s.sourceLanguage,
                tonePreset: s.tonePreset,
                glossary: g,
                rollingSummary,
                model: s.textModel,
              },
              quotaCtx
            );

            rollingSummary = result.rollingSummary || rollingSummary;

            for (const p of batch) {
              const pageRes = result.pages.find((rp) => rp.pageId === p.id);
              const map = new Map<string, string>(
                (pageRes?.translations ?? []).map((t) => [t.blockId, t.translatedText])
              );

              patchPage(p.id, (curr) => ({
                ...curr,
                blocks: curr.blocks.map((blk) => {
                  const nextText = map.get(blk.id) ?? blk.translatedText;
                  const fitted = autoFitBlockFontSize(blk, nextText);
                  return {
                    ...blk,
                    translatedText: nextText,
                    style: { ...blk.style, fontSize: fitted },
                  };
                }),
                hasTranslated: true,
                status: 'translated',
              }));
              translatedPageCount++;
            }
          } catch (err) {
            if (isAbortError(err)) {
              for (const p of batch) {
                patchPage(p.id, (curr) => ({
                  ...curr,
                  status: curr.hasTranslated ? 'translated' : curr.hasCleaned ? 'cleaned' : curr.hasDetected ? 'detected' : 'idle',
                }));
              }
              break;
            }
            const msg = formatGeminiErrorInThai(err);
            for (const p of batch) {
              patchPage(p.id, (curr) => ({
                ...curr,
                status: 'error',
                errorMessage: msg,
                failedStep: 'translate',
              }));
            }
            pushToast({
              type: 'error',
              title: `แปลภาษาชุดที่ ${bIdx + 1} ไม่สำเร็จ`,
              message: msg,
              retryAction: { label: 'ลองใหม่', step: 'translate' },
            });
          }
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      }

      if (translatedPageCount > 0 && !controller.signal.aborted) {
        updateLayers({ text: true });
        pushToast({
          type: 'success',
          title: `แปลไทยสำเร็จ ${translatedPageCount} หน้า`,
          message: 'จัดขนาดฟอนต์อัตโนมัติ (Auto-Fit) และตัดคำไทยตามพยางค์แล้ว',
        });
      }
    },
    [buildQuotaCtx, patchPage, pushToast, updateLayers]
  );

  // Full 1-Click Auto All Pipeline (1-Pass OCR+Translate cuts API requests by 50%!)
  const runAutoAll = useCallback(async () => {
    const targets = pagesRef.current;
    if (targets.length === 0) return;

    const s = settingsRef.current;
    const g = glossaryRef.current;
    const keyPool = parseApiKeyPool(s.apiKey, s.extraApiKeys);
    const liveApi = keyPool.length > 0 || hasServerKeyRef.current;

    if (!liveApi || !s.singlePassAutoAll) {
      await detectPages();
      await cleanPages();
      await translatePages();
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const quotaCtx = buildQuotaCtx(s, controller.signal);
    let rollingSummary = '';
    let completedCount = 0;

    setProgress({
      active: true,
      stepLabel: 'โหมดประหยัดโควต้า 2x: ดึงข้อความ + แปลไทย + คลีนภาพ...',
      current: 0,
      total: targets.length,
    });

    try {
      for (let i = 0; i < targets.length; i++) {
        if (controller.signal.aborted) break;
        const page = pagesRef.current.find((p) => p.id === targets[i].id) ?? targets[i];
        setProgress((prev) => ({
          ...prev,
          current: i + 1,
          detail: page.name,
          cooldownSeconds: undefined,
        }));
        patchPage(page.id, (p) => ({ ...p, status: 'processing', errorMessage: undefined }));

        try {
          let workingPage = page;

          // Step A: 1-Pass OCR + Thai translation (skips already translated pages!)
          if (!(workingPage.hasDetected && workingPage.hasTranslated && workingPage.blocks.length > 0)) {
            if (!workingPage.hasDetected) {
              const { base64, mimeType } = await getApiImagePayload(workingPage);
              try {
                const res = await runDetectAndTranslatePage(
                  {
                    imageBase64: base64,
                    mimeType,
                    readingDirection: s.readingDirection,
                    sourceLanguage: s.sourceLanguage,
                    tonePreset: s.tonePreset,
                    glossary: g,
                    rollingSummary,
                    includeSfx: s.cleaningScope !== 'keep_sfx',
                    model: s.textModel,
                  },
                  quotaCtx
                );
                rollingSummary = res.rollingSummary || rollingSummary;

                const nextBlocks = res.blocks.map((raw) => {
                  const baseBlock = rawBlockToTextBlock(raw, workingPage.width, workingPage.height);
                  const text = raw.translatedText || '';
                  const fitted = text ? autoFitBlockFontSize(baseBlock, text) : baseBlock.style.fontSize;
                  return {
                    ...baseBlock,
                    translatedText: text,
                    style: { ...baseBlock.style, fontSize: fitted },
                  };
                });

                workingPage = {
                  ...workingPage,
                  blocks: nextBlocks,
                  hasDetected: true,
                  hasTranslated: true,
                  status: 'translated',
                };
                patchPage(page.id, (p) => ({
                  ...p,
                  blocks: nextBlocks,
                  hasDetected: true,
                  hasTranslated: true,
                  status: p.hasCleaned ? 'translated' : 'processing',
                }));
                updateLayers({ text: true });
              } catch (apiErr) {
                if (isAbortError(apiErr)) throw apiErr;
                if (isDailyOrZeroQuotaError(apiErr)) {
                  const localRaw = await detectTextRegionsLocally(
                    workingPage.originalUrl,
                    s.readingDirection,
                    s.cleaningScope !== 'keep_sfx'
                  );
                  const nextBlocks = localRaw.map((raw) =>
                    rawBlockToTextBlock(raw, workingPage.width, workingPage.height)
                  );
                  workingPage = {
                    ...workingPage,
                    blocks: nextBlocks,
                    hasDetected: true,
                    hasTranslated: false,
                    status: 'detected',
                  };
                  patchPage(page.id, (p) => ({
                    ...p,
                    blocks: nextBlocks,
                    hasDetected: true,
                    hasTranslated: false,
                  }));
                } else {
                  throw apiErr;
                }
              }
            } else if (workingPage.blocks.length > 0) {
              // Already detected, just translate
              const trRes = await runTranslatePagesBatch(
                {
                  pages: [
                    {
                      pageId: workingPage.id,
                      pageName: workingPage.name,
                      blocks: workingPage.blocks.map((b) => ({
                        id: b.id,
                        category: b.category,
                        originalText: b.originalText,
                        isVertical: b.isVertical,
                      })),
                    },
                  ],
                  sourceLanguage: s.sourceLanguage,
                  tonePreset: s.tonePreset,
                  glossary: g,
                  rollingSummary,
                  model: s.textModel,
                },
                quotaCtx
              );
              rollingSummary = trRes.rollingSummary || rollingSummary;
              const pageRes = trRes.pages.find((rp) => rp.pageId === workingPage.id);
              const map = new Map<string, string>(
                (pageRes?.translations ?? []).map((t) => [t.blockId, t.translatedText])
              );
              const nextBlocks = workingPage.blocks.map((blk) => {
                const nextText = map.get(blk.id) ?? blk.translatedText;
                const fitted = autoFitBlockFontSize(blk, nextText);
                return {
                  ...blk,
                  translatedText: nextText,
                  style: { ...blk.style, fontSize: fitted },
                };
              });
              workingPage = {
                ...workingPage,
                blocks: nextBlocks,
                hasTranslated: true,
                status: 'translated',
              };
              patchPage(page.id, (p) => ({
                ...p,
                blocks: nextBlocks,
                hasTranslated: true,
              }));
              updateLayers({ text: true });
            }
          }

          // Step B: Clean image immediately (Local 0-quota by default, or AI with instant Local fallback)
          if (!workingPage.hasCleaned && workingPage.blocks.length > 0) {
            if (s.cleaningMode === 'ai') {
              try {
                const { base64, mimeType } = await getApiImagePayload(workingPage);
                const cleanRes = await runCleanPageWithAI(
                  {
                    imageBase64: base64,
                    mimeType,
                    cleaningScope: s.cleaningScope,
                    model: s.imageModel,
                  },
                  buildQuotaCtx(s, controller.signal)
                );
                patchPage(page.id, (p) => ({
                  ...p,
                  cleanedUrl: cleanRes.imageDataUrl,
                  cleanedMode: 'ai',
                  hasCleaned: true,
                  status: p.hasTranslated ? 'translated' : 'cleaned',
                }));
              } catch (aiErr) {
                if (isAbortError(aiErr)) throw aiErr;
                const cleanedUrl = await cleanPageLocally(
                  workingPage.originalUrl,
                  workingPage.blocks,
                  s.cleaningScope
                );
                patchPage(page.id, (p) => ({
                  ...p,
                  cleanedUrl,
                  cleanedMode: 'local',
                  hasCleaned: true,
                  status: p.hasTranslated ? 'translated' : 'cleaned',
                }));
              }
            } else {
              const cleanedUrl = await cleanPageLocally(
                workingPage.originalUrl,
                workingPage.blocks,
                s.cleaningScope,
                {
                  onBlockProgress: (bCur, bTotal, isFloating) => {
                    setProgress((prev) => ({
                      ...prev,
                      detail: `${workingPage.name} • คลีนกล่อง ${bCur}/${bTotal} (${
                        isFloating ? 'Patch' : 'Bubble'
                      })`,
                    }));
                  },
                }
              );
              patchPage(page.id, (p) => ({
                ...p,
                cleanedUrl,
                cleanedMode: 'local',
                hasCleaned: true,
                status: p.hasTranslated ? 'translated' : 'cleaned',
              }));
            }
            updateLayers({ cleaned: true });
          } else {
            patchPage(page.id, (p) => ({
              ...p,
              status: p.hasTranslated ? 'translated' : p.hasCleaned ? 'cleaned' : 'detected',
            }));
          }

          completedCount++;
        } catch (err) {
          if (isAbortError(err)) {
            patchPage(page.id, (p) => ({
              ...p,
              status: p.hasTranslated ? 'translated' : p.hasCleaned ? 'cleaned' : p.hasDetected ? 'detected' : 'idle',
            }));
            break;
          }
          const msg = formatGeminiErrorInThai(err);
          patchPage(page.id, (p) => ({
            ...p,
            status: 'error',
            errorMessage: msg,
            failedStep: 'detect',
          }));
          pushToast({
            type: 'error',
            title: `แปลอัตโนมัติไม่สำเร็จ: ${page.name}`,
            message: msg,
            retryAction: { label: 'ลองใหม่', pageId: page.id, step: 'detect' },
          });
        }
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    }

    if (completedCount > 0 && !controller.signal.aborted) {
      updateLayers({ cleaned: true, text: true });
      pushToast({
        type: 'success',
        title: `แปลครบจบในคลิกเดียวสำเร็จ ${completedCount}/${targets.length} หน้า`,
        message: 'ใช้โหมดประหยัดโควต้า 2 เท่า + คลีนภาพ Local ไม่เสียโควต้าภาพ',
      });
    }
  }, [buildQuotaCtx, cleanPages, detectPages, patchPage, pushToast, translatePages, updateLayers]);

  const retryFailedPage = useCallback(
    async (page: MangaPage) => {
      if (page.failedStep === 'clean') await cleanPages([page.id]);
      else if (page.failedStep === 'translate') await translatePages([page.id]);
      else await detectPages([page.id]);
    },
    [detectPages, cleanPages, translatePages]
  );

  const retryFromToast = useCallback(
    async (toast: ToastMessage) => {
      dismissToast(toast.id);
      const step = toast.retryAction?.step;
      const pid = toast.retryAction?.pageId;
      if (step === 'clean') await cleanPages(pid ? [pid] : undefined);
      else if (step === 'translate') await translatePages(pid ? [pid] : undefined);
      else await detectPages(pid ? [pid] : undefined);
    },
    [dismissToast, detectPages, cleanPages, translatePages]
  );

  // Step 5: Exports
  const handleExportCurrentPage = useCallback(
    async (format: 'png' | 'webp') => {
      if (!activePage) return;
      try {
        setProgress({
          active: true,
          stepLabel: `กำลังส่งออก ${format.toUpperCase()}...`,
          current: 1,
          total: 1,
          detail: activePage.name,
        });
        const filename = await exportCurrentPage(activePage, format);
        pushToast({
          type: 'success',
          title: 'ส่งออกไฟล์เรียบร้อย',
          message: filename,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'ส่งออกไม่สำเร็จ',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      }
    },
    [activePage, pushToast]
  );

  const handleExportZip = useCallback(
    async (format: 'png' | 'webp') => {
      if (pagesRef.current.length === 0) return;
      try {
        setProgress({
          active: true,
          stepLabel: 'กำลังรวมไฟล์ .ZIP...',
          current: 0,
          total: pagesRef.current.length,
        });
        const filename = await exportBatchZip(pagesRef.current, format, (current, total, name) =>
          setProgress((p) => ({ ...p, current, total, detail: name }))
        );
        pushToast({
          type: 'success',
          title: 'ส่งออกไฟล์ .ZIP สำเร็จ',
          message: filename,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'ส่งออก .ZIP ไม่สำเร็จ',
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
      }
    },
    [pushToast]
  );

  const handleExportStitch = useCallback(async () => {
    if (pagesRef.current.length === 0) return;
    try {
      setProgress({
        active: true,
        stepLabel: 'กำลังต่อภาพยาว Manhwa...',
        current: 0,
        total: pagesRef.current.length,
      });
      const { filename, wasScaled } = await exportStitchedManhwaPng(
        pagesRef.current,
        (current, total, name) => setProgress((p) => ({ ...p, current, total, detail: name }))
      );
      pushToast({
        type: 'success',
        title: 'ต่อภาพยาว Manhwa สำเร็จ',
        message: wasScaled
          ? `${filename} (ปรับสเกลอัตโนมัติให้ไม่เกินขีดจำกัดเบราว์เซอร์)`
          : filename,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'ต่อภาพยาวไม่สำเร็จ',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    }
  }, [pushToast]);

  const handleExportCurrentPagePsd = useCallback(async () => {
    if (!activePage) return;
    try {
      setProgress({
        active: true,
        stepLabel: 'กำลังสร้างไฟล์ PSD แยกเลเยอร์...',
        current: 1,
        total: 1,
        detail: activePage.name,
      });
      const filename = await exportCurrentPagePsd(activePage);
      pushToast({
        type: 'success',
        title: 'ส่งออก PSD แยกเลเยอร์สำเร็จ',
        message: `${filename} (Original / Cleaned Background / Thai Typography)`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'ส่งออก PSD ไม่สำเร็จ',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    }
  }, [activePage, pushToast]);

  const handleExportBatchPsdZip = useCallback(async () => {
    if (pagesRef.current.length === 0) return;
    try {
      setProgress({
        active: true,
        stepLabel: 'กำลังสร้าง PSD ทุกหน้าเป็น .ZIP...',
        current: 0,
        total: pagesRef.current.length,
      });
      const filename = await exportBatchPsdZip(pagesRef.current, (current, total, name) =>
        setProgress((p) => ({ ...p, current, total, detail: name }))
      );
      pushToast({
        type: 'success',
        title: 'ส่งออก PSD แยกเลเยอร์ (.ZIP) สำเร็จ',
        message: filename,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'ส่งออก PSD .ZIP ไม่สำเร็จ',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    }
  }, [pushToast]);

  const handleExportPdf = useCallback(async () => {
    if (pagesRef.current.length === 0) return;
    try {
      setProgress({
        active: true,
        stepLabel: 'กำลังรวมทุกหน้าเป็นไฟล์ .PDF...',
        current: 0,
        total: pagesRef.current.length,
      });
      const filename = await exportAllPagesPdf(pagesRef.current, (current, total, name) =>
        setProgress((p) => ({ ...p, current, total, detail: name }))
      );
      pushToast({
        type: 'success',
        title: 'ส่งออกเป็น PDF สำเร็จ',
        message: filename,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'ส่งออก PDF ไม่สำเร็จ',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setProgress({ active: false, stepLabel: '', current: 0, total: 0 });
    }
  }, [pushToast]);

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Shift+Z, Ctrl+D, Delete)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (inInput) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === 'd' && selectedBlockId) {
        e.preventDefault();
        duplicateBlock(selectedBlockId);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedBlockId) {
        e.preventDefault();
        deleteBlock(selectedBlockId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, selectedBlockId, duplicateBlock, deleteBlock]);

  return {
    pages,
    activePage,
    activePageId,
    selectedBlockId,
    rightTab,
    settings,
    glossary,
    hasServerKey,
    hasApiKey,
    apiKeyCount,
    layers,
    progress,
    toasts,
    canUndo,
    canRedo,
    cancelPipeline,
    setRightTab,
    setSelectedBlockId,
    selectPage,
    updateSettings,
    updateLayers,
    handleUploadFiles,
    loadSampleManga,
    loadSampleManhwa,
    movePage,
    deletePage,
    slicePageManually,
    updateBlock,
    updateBlockStyle,
    applyStyleToAllInPage,
    autoFitBlock,
    autoFitAllInPage,
    addTextBlock,
    duplicateBlock,
    deleteBlock,
    commitHistorySnapshot,
    undo,
    redo,
    addGlossaryEntry,
    updateGlossaryEntry,
    deleteGlossaryEntry,
    detectPages,
    cleanPages,
    recleanSingleBlock,
    applyHealingBrush,
    translatePages,
    runAutoAll,
    retryFailedPage,
    retryFromToast,
    dismissToast,
    handleExportCurrentPage,
    handleExportCurrentPagePsd,
    handleExportZip,
    handleExportBatchPsdZip,
    handleExportPdf,
    handleExportStitch,
  };
}
