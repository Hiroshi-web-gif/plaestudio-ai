import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Copy,
  Eraser,
  Eye,
  Hand,
  Layers,
  Maximize2,
  MousePointer2,
  Paintbrush,
  Pencil,
  Plus,
  RotateCw,
  ScanText,
  Scissors,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  UploadCloud,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CleaningMode,
  CleaningScope,
  CompareMode,
  HealingBrushMode,
  LayerVisibility,
  MangaPage,
  TextBlock,
} from '../types/studio';
import { CATEGORY_META } from '../types/studio';
import { renderPageComposite } from '../utils/canvasRenderer';
import { loadImageElement } from '../utils/imageProcessing';

interface CanvasWorkspaceProps {
  page: MangaPage | null;
  selectedBlockId: string | null;
  layers: LayerVisibility;
  cleaningMode: CleaningMode;
  cleaningScope: CleaningScope;
  autoSliceEnabled: boolean;
  sliceHeight: number;
  isBusy: boolean;
  onSelectBlock: (id: string | null) => void;
  onChangeLayers: (patch: Partial<LayerVisibility>) => void;
  onChangeCleaningMode: (mode: CleaningMode) => void;
  onChangeCleaningScope: (scope: CleaningScope) => void;
  onToggleAutoSlice: (val: boolean) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onLoadSampleManga: () => void;
  onLoadSampleManhwa: () => void;
  onUpdateBlock: (blockId: string, patch: Partial<TextBlock>, commitHistory?: boolean) => void;
  onCommitHistorySnapshot: () => void;
  onAddTextBlock: () => void;
  onDuplicateBlock: (blockId: string) => void;
  onDeleteBlock: (blockId: string) => void;
  onDetectCurrentPage: () => void;
  onCleanCurrentPage: () => void;
  onTranslateCurrentPage: () => void;
  onApplyHealingBrush: (
    points: { x: number; y: number }[],
    brushSize: number,
    mode: HealingBrushMode
  ) => void;
}

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface InteractionState {
  kind: 'move' | 'resize' | 'rotate' | 'pan' | 'split' | 'brush';
  blockId?: string;
  handle?: ResizeHandle;
  startClientX: number;
  startClientY: number;
  startBlock?: { x: number; y: number; width: number; height: number; rotation: number };
  startPan?: { x: number; y: number };
  brushPoints?: { x: number; y: number }[];
  hasMoved: boolean;
}

export const CanvasWorkspace: React.FC<CanvasWorkspaceProps> = ({
  page,
  selectedBlockId,
  layers,
  cleaningMode,
  cleaningScope,
  autoSliceEnabled,
  sliceHeight,
  isBusy,
  onSelectBlock,
  onChangeLayers,
  onChangeCleaningMode,
  onChangeCleaningScope,
  onToggleAutoSlice,
  onUploadFiles,
  onLoadSampleManga,
  onLoadSampleManhwa,
  onUpdateBlock,
  onCommitHistorySnapshot,
  onAddTextBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onDetectCurrentPage,
  onCleanCurrentPage,
  onTranslateCurrentPage,
  onApplyHealingBrush,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileDropInputRef = useRef<HTMLInputElement>(null);
  const inlineTextareaRef = useRef<HTMLTextAreaElement>(null);

  const [zoom, setZoom] = useState<number>(0.75);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [panToolActive, setPanToolActive] = useState(false);
  const [brushToolActive, setBrushToolActive] = useState(false);
  const [brushMode, setBrushMode] = useState<HealingBrushMode>('patch');
  const [brushSize, setBrushSize] = useState<number>(28);
  const [brushPreviewPoints, setBrushPreviewPoints] = useState<{ x: number; y: number }[]>([]);
  const [forceOriginal, setForceOriginal] = useState(false);
  const [compareMode, setCompareMode] = useState<CompareMode>('normal');
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [fontsLoadedTick, setFontsLoadedTick] = useState(0);

  const [origImg, setOrigImg] = useState<HTMLImageElement | null>(null);
  const [cleanImg, setCleanImg] = useState<HTMLImageElement | null>(null);

  const interactionRef = useRef<InteractionState | null>(null);
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    startMidX: number;
    startMidY: number;
    startPan: { x: number; y: number };
  } | null>(null);
  const lastBreakpointBucketRef = useRef<number | null>(null);

  // Re-render canvas cleanly once Thai Google Fonts finish downloading
  useEffect(() => {
    let active = true;
    if (document.fonts) {
      document.fonts.ready.then(() => {
        if (active) setFontsLoadedTick((t) => t + 1);
      });
      const onDone = () => {
        if (active) setFontsLoadedTick((t) => t + 1);
      };
      document.fonts.addEventListener('loadingdone', onDone);
      return () => {
        active = false;
        document.fonts.removeEventListener('loadingdone', onDone);
      };
    }
    return undefined;
  }, []);

  // Load current page images
  useEffect(() => {
    let cancelled = false;
    setEditingBlockId(null);
    if (!page) {
      setOrigImg(null);
      setCleanImg(null);
      return;
    }

    loadImageElement(page.originalUrl)
      .then((img) => {
        if (!cancelled) setOrigImg(img);
      })
      .catch(() => {
        if (!cancelled) setOrigImg(null);
      });

    if (page.cleanedUrl) {
      loadImageElement(page.cleanedUrl)
        .then((img) => {
          if (!cancelled) setCleanImg(img);
        })
        .catch(() => {
          if (!cancelled) setCleanImg(null);
        });
    } else {
      setCleanImg(null);
    }

    return () => {
      cancelled = true;
    };
  }, [page?.id, page?.originalUrl, page?.cleanedUrl]);

  // Fit page nicely into viewport when switching pages
  const fitToScreen = useCallback(() => {
    if (!page || !viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const isCompact = rect.width < 640;
    const availW = Math.max(160, rect.width - (isCompact ? 16 : 72));
    const availH = Math.max(160, rect.height - (isCompact ? 76 : 130));
    const scale = Math.min(availW / page.width, availH / page.height, 1.5);
    setZoom(Math.max(0.25, Math.min(3, Number(scale.toFixed(2)))));
    setPan({ x: 0, y: 0 });
  }, [page?.id, page?.width, page?.height]);

  useEffect(() => {
    fitToScreen();
  }, [fitToScreen]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      const bucket = width < 640 ? 0 : width < 1024 ? 1 : 2;
      if (lastBreakpointBucketRef.current !== null && lastBreakpointBucketRef.current !== bucket) {
        fitToScreen();
      }
      lastBreakpointBucketRef.current = bucket;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitToScreen]);

  // Redraw canvas whenever page, images, layers, compare state, or fonts change
  useEffect(() => {
    if (!page || !canvasRef.current) return;
    renderPageComposite(canvasRef.current, page, origImg, cleanImg, {
      layers,
      forceOriginal,
      compareMode,
      splitRatio,
      drawGuides: layers.guides,
      selectedBlockId,
      forExport: false,
    });
  }, [
    page,
    origImg,
    cleanImg,
    layers,
    forceOriginal,
    compareMode,
    splitRatio,
    selectedBlockId,
    fontsLoadedTick,
  ]);

  // Focus inline textarea on double-click edit
  useEffect(() => {
    if (editingBlockId && inlineTextareaRef.current) {
      inlineTextareaRef.current.focus();
      inlineTextareaRef.current.select();
    }
  }, [editingBlockId]);

  // Keyboard shortcuts (Space pan)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (e.code === 'Space' && !inInput) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Pointer drag handling for move / resize / rotate / pan / split slider
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const state = interactionRef.current;
      if (!state || !page) return;

      const dxScreen = e.clientX - state.startClientX;
      const dyScreen = e.clientY - state.startClientY;

      if (state.kind === 'pan' && state.startPan) {
        setPan({
          x: state.startPan.x + dxScreen,
          y: state.startPan.y + dyScreen,
        });
        return;
      }

      if (state.kind === 'brush' && canvasRef.current && state.brushPoints) {
        const rect = canvasRef.current.getBoundingClientRect();
        const ix = Math.max(0, Math.min(page.width, (e.clientX - rect.left) / zoom));
        const iy = Math.max(0, Math.min(page.height, (e.clientY - rect.top) / zoom));
        const last = state.brushPoints[state.brushPoints.length - 1];
        if (!last || Math.hypot(ix - last.x, iy - last.y) >= 2) {
          state.brushPoints.push({ x: ix, y: iy });
          setBrushPreviewPoints([...state.brushPoints]);
        }
        return;
      }

      if (state.kind === 'split' && canvasRef.current) {
        const rect = canvasRef.current.getBoundingClientRect();
        const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
        setSplitRatio(Math.max(0.03, Math.min(0.97, ratio)));
        return;
      }

      if (!state.blockId || !state.startBlock) return;
      const dx = dxScreen / zoom;
      const dy = dyScreen / zoom;

      if (!state.hasMoved && (Math.abs(dxScreen) > 2 || Math.abs(dyScreen) > 2)) {
        state.hasMoved = true;
        onCommitHistorySnapshot();
      }
      if (!state.hasMoved) return;

      if (state.kind === 'move') {
        const nx = Math.round(
          Math.max(-state.startBlock.width * 0.5, Math.min(page.width - state.startBlock.width * 0.5, state.startBlock.x + dx))
        );
        const ny = Math.round(
          Math.max(-state.startBlock.height * 0.5, Math.min(page.height - state.startBlock.height * 0.5, state.startBlock.y + dy))
        );
        onUpdateBlock(state.blockId, { x: nx, y: ny }, false);
        return;
      }

      if (state.kind === 'resize' && state.handle) {
        let { x, y, width, height } = state.startBlock;
        const minW = 40;
        const minH = 30;
        const h = state.handle;

        if (h.includes('e')) {
          width = Math.max(minW, width + dx);
        }
        if (h.includes('s')) {
          height = Math.max(minH, height + dy);
        }
        if (h.includes('w')) {
          const newW = Math.max(minW, width - dx);
          x += width - newW;
          width = newW;
        }
        if (h.includes('n')) {
          const newH = Math.max(minH, height - dy);
          y += height - newH;
          height = newH;
        }

        onUpdateBlock(
          state.blockId,
          {
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(width),
            height: Math.round(height),
          },
          false
        );
        return;
      }

      if (state.kind === 'rotate' && canvasRef.current) {
        const block = page.blocks.find((b) => b.id === state.blockId);
        if (!block) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const cx = rect.left + (state.startBlock.x + state.startBlock.width / 2) * zoom;
        const cy = rect.top + (state.startBlock.y + state.startBlock.height / 2) * zoom;
        const angleRad = Math.atan2(e.clientY - cy, e.clientX - cx);
        const deg = Math.round((angleRad * 180) / Math.PI + 90);
        onUpdateBlock(
          state.blockId,
          { style: { ...block.style, rotation: Math.max(-180, Math.min(180, deg)) } },
          false
        );
      }
    };

    const onPointerUp = () => {
      const state = interactionRef.current;
      interactionRef.current = null;
      if (state?.kind === 'brush' && state.brushPoints && state.brushPoints.length > 0) {
        const pts = [...state.brushPoints];
        setBrushPreviewPoints([]);
        onApplyHealingBrush(pts, brushSize, brushMode);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [page, zoom, brushSize, brushMode, onUpdateBlock, onCommitHistorySnapshot, onApplyHealingBrush]);

  // Ctrl/Cmd + Mouse Wheel zoom
  const handleWheel = (e: React.WheelEvent) => {
    if (!page) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      setZoom((z) => Math.max(0.25, Math.min(3, Number((z + delta).toFixed(2)))));
    } else if (!panToolActive) {
      setPan((p) => ({
        x: p.x - e.deltaX,
        y: p.y - e.deltaY,
      }));
    }
  };

  const selectedBlock = useMemo(
    () => page?.blocks.find((b) => b.id === selectedBlockId) ?? null,
    [page, selectedBlockId]
  );

  const editingBlock = useMemo(
    () => page?.blocks.find((b) => b.id === editingBlockId) ?? null,
    [page, editingBlockId]
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  // Empty State Drag & Drop Zone
  if (!page) {
    return (
      <main
        className={`flex-1 h-full overflow-y-auto canvas-stage-bg flex items-center justify-center p-3 sm:p-6 relative transition-colors ${
          isDragOver ? 'ring-2 ring-inset ring-indigo-500 bg-indigo-950/20' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
      >
        <div className="max-w-xl w-full rounded-xl sm:rounded-2xl bg-[#181B24]/92 border border-[#2A3042] shadow-2xl p-4 sm:p-8 my-auto text-center backdrop-blur-md">
          <div className="w-11 h-11 sm:w-16 sm:h-16 mx-auto rounded-xl sm:rounded-2xl bg-gradient-to-br from-indigo-500/25 to-violet-600/25 border border-indigo-500/35 flex items-center justify-center mb-3 sm:mb-5">
            <UploadCloud className="w-5 h-5 sm:w-8 sm:h-8 text-indigo-400" />
          </div>

          <h2 className="text-base sm:text-xl font-bold text-white tracking-tight">
            ลากไฟล์มังงะ / มังฮวา มาวางที่นี่
          </h2>
          <p className="text-[11px] sm:text-xs text-[#94A0B8] mt-1.5 sm:mt-2 leading-relaxed max-w-md mx-auto">
            รองรับไฟล์ภาพ <span className="text-[#E2E8F0] font-medium">JPG, PNG, WEBP</span> หลายไฟล์พร้อมกัน รวมถึง{' '}
            <span className="text-[#E2E8F0] font-medium">.PDF</span> และ{' '}
            <span className="text-[#E2E8F0] font-medium">.ZIP</span> (แปลงหน้า PDF และแตกไฟล์อัตโนมัติในเบราว์เซอร์)
          </p>

          {/* Auto-slice toggle card */}
          <div className="mt-3.5 sm:mt-5 inline-flex items-center gap-2 sm:gap-3 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-[#0F1117] border border-[#2A3042]">
            <Scissors className="w-4 h-4 text-violet-400" />
            <div className="text-left">
              <div className="text-[11px] font-medium text-[#E2E8F0]">
                ตัดภาพมังฮวายาวอัตโนมัติ (Long-Strip Slicer)
              </div>
              <div className="text-[10px] text-[#7D8AA5]">
                ตัดที่ความสูง ~{sliceHeight}px ตามช่องว่างระหว่างเฟรมโดยไม่เสียความคมชัด
              </div>
            </div>
            <button
              id="btn-empty-autoslice"
              onClick={() => onToggleAutoSlice(!autoSliceEnabled)}
              className={`w-10 h-5 rounded-full transition-colors relative cursor-pointer ${
                autoSliceEnabled ? 'bg-indigo-600' : 'bg-[#30374D]'
              }`}
              aria-label="เปิด/ปิดระบบตัดภาพยาวอัตโนมัติ"
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                  autoSliceEnabled ? 'left-[22px]' : 'left-0.5'
                }`}
              />
            </button>
          </div>

          <div className="mt-4 sm:mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
            <label
              id="btn-empty-upload"
              className={`relative overflow-hidden w-full sm:w-auto px-5 h-9 sm:h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 transition-all cursor-pointer select-none ${
                isBusy ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
              <input
                id="input-empty-upload"
                ref={fileDropInputRef}
                type="file"
                accept="image/*,.pdf,.zip"
                multiple
                disabled={isBusy}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  if (files.length > 0) {
                    onUploadFiles(files);
                  }
                }}
              />
              <UploadCloud className="w-4 h-4 pointer-events-none" />
              <span className="pointer-events-none">เลือกไฟล์ภาพ / PDF / .ZIP</span>
            </label>
          </div>

          <div className="mt-6 pt-5 border-t border-[#2A3042]">
            <p className="text-[10px] text-[#7D8AA5] uppercase tracking-wider font-semibold mb-3">
              หรือทดลองใช้งานทันทีด้วยหน้าตัวอย่าง
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                id="btn-empty-sample-manga"
                disabled={isBusy}
                onClick={onLoadSampleManga}
                className="p-3 rounded-xl bg-[#1E2230] hover:bg-[#272D40] border border-[#2F364C] hover:border-indigo-500/50 text-left transition-all flex items-center gap-3 cursor-pointer"
              >
                <div className="w-9 h-9 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center shrink-0">
                  <BookOpen className="w-4 h-4 text-indigo-400" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-white">มังงะญี่ปุ่น (R→L)</div>
                  <div className="text-[10px] text-[#8390AA]">900×1350 • ขาว-ดำ + สกรีนโทน</div>
                </div>
              </button>

              <button
                id="btn-empty-sample-manhwa"
                disabled={isBusy}
                onClick={onLoadSampleManhwa}
                className="p-3 rounded-xl bg-[#1E2230] hover:bg-[#272D40] border border-[#2F364C] hover:border-violet-500/50 text-left transition-all flex items-center gap-3 cursor-pointer"
              >
                <div className="w-9 h-9 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center shrink-0">
                  <ScrollText className="w-4 h-4 text-violet-400" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-white">มังฮวายาว (L→R)</div>
                  <div className="text-[10px] text-[#8390AA]">800×2880 • ทดสอบตัดภาพอัตโนมัติ</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  const cursorClass =
    spacePressed || panToolActive ? 'cursor-grab active:cursor-grabbing' : 'cursor-default';

  const scaledW = page.width * zoom;
  const scaledH = page.height * zoom;

  return (
    <main
      className={`flex-1 h-full flex flex-col relative overflow-hidden ${
        isDragOver ? 'ring-2 ring-inset ring-indigo-500' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Top Sub-Toolbar: Layer Visibility & Single-Page Quick Actions */}
      <div className="h-10 shrink-0 bg-[#141720] border-b border-[#2A3042] px-3 flex items-center justify-between gap-2 select-none z-20">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[10px] text-[#7D8AA5] inline-flex items-center gap-1 mr-1">
            <Layers className="w-3 h-3" />
            เลเยอร์:
          </span>
          {(
            [
              { key: 'original', label: 'ต้นฉบับ' },
              { key: 'cleaned', label: 'ภาพคลีน' },
              { key: 'text', label: 'ข้อความไทย' },
              { key: 'guides', label: 'กรอบ Guides' },
            ] as const
          ).map((item) => {
            const active = layers[item.key];
            return (
              <button
                key={item.key}
                id={`layer-toggle-${item.key}`}
                onClick={() => onChangeLayers({ [item.key]: !active })}
                className={`h-6 px-2 rounded-md text-[10px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-indigo-500/20 border-indigo-500/45 text-indigo-200'
                    : 'bg-[#1D212E] border-[#2A3042] text-[#7D8AA5] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Single-page triggers */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] text-[#6E7A94] mr-1">หน้านี้:</span>
          <button
            id="btn-page-detect"
            disabled={isBusy}
            onClick={onDetectCurrentPage}
            className="h-6 px-2 rounded-md bg-[#1E2230] hover:bg-[#2A3044] border border-[#30374F] text-[10px] text-[#C6CFE2] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            title="ดึงข้อความเฉพาะหน้านี้"
          >
            <ScanText className="w-3 h-3 text-indigo-400" />
            OCR
          </button>
          <button
            id="btn-page-clean"
            disabled={isBusy}
            onClick={onCleanCurrentPage}
            className="h-6 px-2 rounded-md bg-[#1E2230] hover:bg-[#2A3044] border border-[#30374F] text-[10px] text-[#C6CFE2] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            title="คลีนภาพเฉพาะหน้านี้"
          >
            <Eraser className="w-3 h-3 text-sky-400" />
            คลีน
          </button>
          <button
            id="btn-page-translate"
            disabled={isBusy || page.blocks.length === 0}
            onClick={onTranslateCurrentPage}
            className="h-6 px-2 rounded-md bg-[#1E2230] hover:bg-[#2A3044] border border-[#30374F] text-[10px] text-[#C6CFE2] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            title="แปลเฉพาะหน้านี้"
          >
            <Sparkles className="w-3 h-3 text-violet-400" />
            แปลไทย
          </button>
        </div>
      </div>

      {/* Main Interactive Viewport */}
      <div
        ref={viewportRef}
        className={`flex-1 overflow-hidden canvas-stage-bg relative flex items-center justify-center touch-none ${cursorClass}`}
        onWheel={handleWheel}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            interactionRef.current = null;
            const t1 = e.touches[0];
            const t2 = e.touches[1];
            pinchRef.current = {
              startDist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
              startZoom: zoom,
              startMidX: (t1.clientX + t2.clientX) / 2,
              startMidY: (t1.clientY + t2.clientY) / 2,
              startPan: { ...pan },
            };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current) {
            const t1 = e.touches[0];
            const t2 = e.touches[1];
            const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            const scale = dist / Math.max(1, pinchRef.current.startDist);
            setZoom(Math.max(0.25, Math.min(3, Number((pinchRef.current.startZoom * scale).toFixed(2)))));
            setPan({
              x: pinchRef.current.startPan.x + (midX - pinchRef.current.startMidX),
              y: pinchRef.current.startPan.y + (midY - pinchRef.current.startMidY),
            });
          }
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) {
            pinchRef.current = null;
          }
        }}
        onPointerDown={(e) => {
          if (spacePressed || panToolActive || e.button === 1) {
            e.preventDefault();
            interactionRef.current = {
              kind: 'pan',
              startClientX: e.clientX,
              startClientY: e.clientY,
              startPan: { ...pan },
              hasMoved: false,
            };
          } else if (brushToolActive && canvasRef.current && e.button === 0) {
            const rect = canvasRef.current.getBoundingClientRect();
            const ix = (e.clientX - rect.left) / zoom;
            const iy = (e.clientY - rect.top) / zoom;
            if (ix >= 0 && ix <= page.width && iy >= 0 && iy <= page.height) {
              e.preventDefault();
              const startPt = { x: ix, y: iy };
              interactionRef.current = {
                kind: 'brush',
                startClientX: e.clientX,
                startClientY: e.clientY,
                brushPoints: [startPt],
                hasMoved: true,
              };
              setBrushPreviewPoints([startPt]);
            }
          } else if (e.target === e.currentTarget || e.target === canvasRef.current) {
            onSelectBlock(null);
            setEditingBlockId(null);
          }
        }}
      >
        {/* Canvas Stage Wrapper */}
        <div
          className="relative shadow-[0_24px_80px_rgba(0,0,0,0.65)] ring-1 ring-white/10 checker-alpha"
          style={{
            width: `${scaledW}px`,
            height: `${scaledH}px`,
            transform: `translate(${pan.x}px, ${pan.y}px)`,
            flexShrink: 0,
          }}
        >
          <canvas
            ref={canvasRef}
            className={`block w-full h-full select-none ${brushToolActive ? 'cursor-crosshair' : ''}`}
            style={{ width: `${scaledW}px`, height: `${scaledH}px` }}
          />

          {/* Live Magic Healing Brush stroke preview */}
          {brushPreviewPoints.length > 0 && (
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none z-30"
              viewBox={`0 0 ${page.width} ${page.height}`}
            >
              {brushPreviewPoints.length === 1 ? (
                <circle
                  cx={brushPreviewPoints[0].x}
                  cy={brushPreviewPoints[0].y}
                  r={brushSize / 2}
                  fill={brushMode === 'patch' ? 'rgba(139, 92, 246, 0.45)' : 'rgba(56, 189, 248, 0.45)'}
                  stroke={brushMode === 'patch' ? '#c4b5fd' : '#7dd3fc'}
                  strokeWidth={2}
                />
              ) : (
                <polyline
                  points={brushPreviewPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={brushMode === 'patch' ? 'rgba(139, 92, 246, 0.55)' : 'rgba(56, 189, 248, 0.55)'}
                  strokeWidth={brushSize}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          )}

          {/* Interactive Overlay for Text Boxes */}
          {!forceOriginal &&
            !brushToolActive &&
            page.blocks.map((block) => {
              const isSelected = block.id === selectedBlockId;
              const isEditing = block.id === editingBlockId;
              const meta = CATEGORY_META[block.category];

              return (
                <div
                  key={block.id}
                  data-block-id={block.id}
                  style={{
                    left: `${block.x * zoom}px`,
                    top: `${block.y * zoom}px`,
                    width: `${block.width * zoom}px`,
                    height: `${block.height * zoom}px`,
                    transform: `rotate(${block.style.rotation}deg)`,
                  }}
                  className={`absolute group ${
                    isSelected
                      ? 'ring-2 ring-indigo-500 z-20'
                      : layers.guides
                      ? 'hover:ring-1 hover:ring-indigo-400/80 z-10'
                      : 'hover:ring-1 hover:ring-indigo-400/60 z-10'
                  } ${spacePressed || panToolActive ? 'pointer-events-none' : 'cursor-move'}`}
                  onPointerDown={(e) => {
                    if (isEditing || spacePressed || panToolActive) return;
                    e.stopPropagation();
                    onSelectBlock(block.id);
                    interactionRef.current = {
                      kind: 'move',
                      blockId: block.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      startBlock: {
                        x: block.x,
                        y: block.y,
                        width: block.width,
                        height: block.height,
                        rotation: block.style.rotation,
                      },
                      hasMoved: false,
                    };
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSelectBlock(block.id);
                    setEditingBlockId(block.id);
                  }}
                >
                  {/* Floating category tag on selection / guides */}
                  {(isSelected || layers.guides) && !isEditing && (
                    <div
                      className="absolute -top-5 left-0 px-1.5 py-0.5 rounded text-[9px] font-semibold text-white whitespace-nowrap pointer-events-none shadow"
                      style={{ backgroundColor: meta.borderColor }}
                    >
                      {meta.label}
                    </div>
                  )}

                  {/* Quick floating duplicate / delete bar on selected block */}
                  {isSelected && !isEditing && (
                    <div
                      className="absolute -top-7 right-0 flex items-center gap-0.5 bg-[#181B24]/95 border border-[#323A52] rounded-md p-0.5 shadow-lg z-30"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => setEditingBlockId(block.id)}
                        className="p-1 rounded hover:bg-[#2A3044] text-indigo-300 hover:text-white cursor-pointer"
                        title="แก้ไขข้อความ"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onDuplicateBlock(block.id)}
                        className="p-1 rounded hover:bg-[#2A3044] text-[#C6CFE2] hover:text-white cursor-pointer"
                        title="ทำสำเนา (Ctrl+D)"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onDeleteBlock(block.id)}
                        className="p-1 rounded hover:bg-rose-500/25 text-rose-400 cursor-pointer"
                        title="ลบกล่องข้อความ (Delete)"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {/* 8 Resize Handles + Rotation Handle */}
                  {isSelected && !isEditing && (
                    <>
                      {/* Rotation handle */}
                      <div
                        className="absolute -top-8 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-indigo-600 border border-white flex items-center justify-center cursor-grab shadow-md"
                        title="ลากเพื่อหมุนกล่องข้อความ"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          interactionRef.current = {
                            kind: 'rotate',
                            blockId: block.id,
                            startClientX: e.clientX,
                            startClientY: e.clientY,
                            startBlock: {
                              x: block.x,
                              y: block.y,
                              width: block.width,
                              height: block.height,
                              rotation: block.style.rotation,
                            },
                            hasMoved: false,
                          };
                        }}
                      >
                        <RotateCw className="w-2.5 h-2.5 text-white" />
                      </div>

                      {(
                        [
                          { h: 'nw', cls: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                          { h: 'n', cls: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                          { h: 'ne', cls: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                          { h: 'e', cls: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
                          { h: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                          { h: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                          { h: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                          { h: 'w', cls: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
                        ] as { h: ResizeHandle; cls: string }[]
                      ).map(({ h, cls }) => (
                        <div
                          key={h}
                          className={`absolute w-3 h-3 rounded-sm bg-white border-2 border-indigo-600 shadow ${cls}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            interactionRef.current = {
                              kind: 'resize',
                              blockId: block.id,
                              handle: h,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              startBlock: {
                                x: block.x,
                                y: block.y,
                                width: block.width,
                                height: block.height,
                                rotation: block.style.rotation,
                              },
                              hasMoved: false,
                            };
                          }}
                        />
                      ))}
                    </>
                  )}

                  {/* Inline double-click Thai editor */}
                  {isEditing && editingBlock && (
                    <textarea
                      ref={inlineTextareaRef}
                      value={editingBlock.translatedText}
                      onChange={(e) =>
                        onUpdateBlock(block.id, { translatedText: e.target.value }, false)
                      }
                      onBlur={() => setEditingBlockId(null)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Escape') setEditingBlockId(null);
                      }}
                      className="w-full h-full bg-white/95 text-[#111827] border-2 border-indigo-500 rounded-md p-1.5 text-center resize-none outline-none shadow-2xl leading-snug"
                      style={{
                        fontFamily: `"${block.style.fontFamily}", "Noto Sans Thai", sans-serif`,
                        fontSize: `${Math.max(12, Math.round(block.style.fontSize * zoom))}px`,
                      }}
                      placeholder="พิมพ์คำแปลภาษาไทย..."
                    />
                  )}
                </div>
              );
            })}

          {/* Before / After Split Slider Divider */}
          {compareMode === 'split' && !forceOriginal && (
            <div
              id="split-compare-divider"
              className="absolute top-0 bottom-0 z-40 w-0.5 bg-white shadow-[0_0_12px_rgba(0,0,0,0.8)] cursor-ew-resize"
              style={{ left: `${splitRatio * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                interactionRef.current = {
                  kind: 'split',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  hasMoved: false,
                };
              }}
            >
              <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-indigo-600 border-2 border-white shadow-xl flex items-center justify-center text-white">
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </div>
              <span className="absolute top-3 right-3 px-2 py-0.5 rounded bg-black/75 text-white text-[10px] font-semibold whitespace-nowrap">
                ต้นฉบับ (Before)
              </span>
              <span className="absolute top-3 left-3 px-2 py-0.5 rounded bg-indigo-600/90 text-white text-[10px] font-semibold whitespace-nowrap">
                แปลแล้ว (After)
              </span>
            </div>
          )}

          {/* Hold-to-Compare indicator pill */}
          {forceOriginal && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-black/80 border border-white/25 text-white text-[11px] font-semibold shadow-lg pointer-events-none">
              กำลังแสดงภาพต้นฉบับ (Before)
            </div>
          )}
        </div>

        {/* Floating Bottom Toolbar Stack (Brush Sub-Toolbar + Main Toolbar) */}
        <div className="absolute bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[calc(100%-12px)] sm:max-w-[calc(100%-24px)] select-none pointer-events-none">
          {/* Dual-Mode Magic Healing Brush Sub-Toolbar */}
          {brushToolActive && (
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#181B24]/95 border border-violet-500/45 backdrop-blur-xl shadow-2xl">
              <div className="flex items-center bg-[#0F1117] border border-[#2A3042] rounded-lg p-0.5">
                <button
                  id="btn-brush-diffusion"
                  onClick={() => setBrushMode('diffusion')}
                  className={`h-6.5 px-2 rounded-md text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    brushMode === 'diffusion'
                      ? 'bg-sky-600 text-white'
                      : 'text-[#94A0B8] hover:text-white'
                  }`}
                  title="เกลี่ยสีเรียบ เหมาะกับบอลลูนและพื้นหลังไล่สี"
                >
                  เกลี่ยสีเรียบ (Diffusion)
                </button>
                <button
                  id="btn-brush-patch"
                  onClick={() => setBrushMode('patch')}
                  className={`h-6.5 px-2 rounded-md text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    brushMode === 'patch'
                      ? 'bg-violet-600 text-white'
                      : 'text-[#94A0B8] hover:text-white'
                  }`}
                  title="ซ่อมลายสกรีนโทน/เส้นสปีด/ฉากหลังด้วย Exemplar Patch Inpainting"
                >
                  ซ่อมลายฉากหลัง (Content-Aware Patch)
                </button>
              </div>
              <div className="flex items-center gap-1.5 px-1">
                <span className="text-[10px] text-[#94A0B8] whitespace-nowrap">ขนาดแปรง</span>
                <input
                  id="slider-brush-size"
                  type="range"
                  min={12}
                  max={64}
                  step={2}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-20 studio-slider"
                />
                <span className="text-[10px] font-semibold text-white tabular-nums w-7 text-right">
                  {brushSize}px
                </span>
              </div>
            </div>
          )}

          {/* Main Floating Bottom Toolbar */}
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 px-1.5 sm:px-2 py-1 sm:py-1.5 rounded-xl sm:rounded-2xl bg-[#181B24]/92 border border-[#323A52] backdrop-blur-xl shadow-2xl">
          {/* Select / Pan / Magic Healing Brush tool */}
          <div className="flex items-center bg-[#0F1117] border border-[#2A3042] rounded-lg p-0.5 shrink-0">
            <button
              onClick={() => {
                setPanToolActive(false);
                setBrushToolActive(false);
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                !panToolActive && !brushToolActive
                  ? 'bg-indigo-600 text-white'
                  : 'text-[#94A0B8] hover:text-white'
              }`}
              title="เครื่องมือเลือก/ย้ายกล่องข้อความ"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setPanToolActive(true);
                setBrushToolActive(false);
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                panToolActive && !brushToolActive
                  ? 'bg-indigo-600 text-white'
                  : 'text-[#94A0B8] hover:text-white'
              }`}
              title="เลื่อนแคนวาส (หรือกด Space ค้าง)"
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
            <button
              id="btn-tool-brush"
              onClick={() => {
                setBrushToolActive((b) => !b);
                setPanToolActive(false);
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                brushToolActive
                  ? 'bg-violet-600 text-white'
                  : 'text-[#94A0B8] hover:text-white'
              }`}
              title="แปรงลบและซ่อมฉากหลัง (Magic Healing Brush)"
            >
              <Paintbrush className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="h-5 w-px bg-[#2A3042] shrink-0" />

          {/* Zoom Controls */}
          <button
            onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}
            className="w-6 h-7 rounded-lg hover:bg-[#272D40] flex items-center justify-center text-[#C6CFE2] shrink-0 cursor-pointer"
            title="ซูมออก"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-medium text-[#E2E8F0] w-10 text-center tabular-nums shrink-0">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
            className="w-6 h-7 rounded-lg hover:bg-[#272D40] flex items-center justify-center text-[#C6CFE2] shrink-0 cursor-pointer"
            title="ซูมเข้า"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={fitToScreen}
            className="h-7 px-2 rounded-lg hover:bg-[#272D40] text-[10px] font-medium text-[#C6CFE2] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            title="ปรับให้พอดีจอ"
          >
            <Maximize2 className="w-3 h-3 shrink-0" />
            <span className="hidden sm:inline">พอดีจอ</span>
          </button>

          <div className="h-5 w-px bg-[#2A3042] shrink-0" />

          {/* Hold-to-Compare + Split-Slider */}
          <button
            id="btn-hold-compare"
            onPointerDown={() => setForceOriginal(true)}
            onPointerUp={() => setForceOriginal(false)}
            onPointerLeave={() => setForceOriginal(false)}
            className={`h-7 px-2 rounded-lg text-[10px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              forceOriginal
                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                : 'bg-[#1E2230] border-[#2E364D] text-[#C6CFE2] hover:text-white hover:bg-[#282F44]'
            }`}
            title="กดค้างเพื่อดูภาพต้นฉบับ"
          >
            <Eye className="w-3 h-3 shrink-0" />
            <span className="hidden md:inline">ดูต้นฉบับ</span>
          </button>

          <button
            id="btn-split-compare"
            onClick={() => setCompareMode((m) => (m === 'split' ? 'normal' : 'split'))}
            className={`h-7 px-2 rounded-lg text-[10px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              compareMode === 'split'
                ? 'bg-indigo-600 border-indigo-400 text-white'
                : 'bg-[#1E2230] border-[#2E364D] text-[#C6CFE2] hover:text-white hover:bg-[#282F44]'
            }`}
            title="เปรียบเทียบแบบสไลเดอร์ซ้าย-ขวา"
          >
            <SlidersHorizontal className="w-3 h-3 shrink-0" />
            <span className="hidden md:inline">เทียบซ้าย-ขวา</span>
          </button>

          <div className="h-5 w-px bg-[#2A3042] shrink-0" />

          {/* Add Text Box */}
          <button
            id="btn-add-textbox"
            onClick={onAddTextBlock}
            className="h-7 px-2 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-500/40 text-indigo-200 text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3 h-3 shrink-0" />
            <Type className="w-3 h-3 shrink-0" />
            <span className="hidden sm:inline">เพิ่มข้อความ</span>
          </button>

          {/* Cleaning Mode quick switch */}
          <button
            id="btn-toggle-clean-mode"
            onClick={() => onChangeCleaningMode(cleaningMode === 'ai' ? 'local' : 'ai')}
            className={`h-7 px-2 rounded-lg text-[10px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cleaningMode === 'ai'
                ? 'bg-sky-500/15 border-sky-500/35 text-sky-200 hover:bg-sky-500/25'
                : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/25'
            }`}
            title="คลิกสลับโหมดคลีนภาพ: AI วาดพื้นหลังทับ (Nano Banana) หรือ คลีนไวแบบประหยัด (Local)"
          >
            {cleaningMode === 'ai' ? (
              <>
                <Sparkles className="w-3 h-3 shrink-0" />
                <span className="hidden lg:inline">AI คลีน</span>
              </>
            ) : (
              <>
                <Zap className="w-3 h-3 shrink-0" />
                <span className="hidden lg:inline">Local</span>
              </>
            )}
          </button>

          {/* Cleaning Scope quick switch */}
          <button
            id="btn-toggle-clean-scope"
            onClick={() => onChangeCleaningScope(cleaningScope === 'all' ? 'keep_sfx' : 'all')}
            className={`h-7 px-2 rounded-lg text-[10px] font-medium inline-flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              cleaningScope === 'keep_sfx'
                ? 'bg-violet-500/20 border-violet-500/45 text-violet-200 hover:bg-violet-500/30'
                : 'bg-[#1E2230] border-[#323A52] text-[#C6CFE2] hover:bg-[#282F44] hover:text-white'
            }`}
            title="คลิกสลับขอบเขตการลบข้อความ: ลบทั้งหมด + SFX หรือ คง SFX ต้นฉบับไว้"
          >
            <Eraser className="w-3 h-3 shrink-0" />
            <span>{cleaningScope === 'keep_sfx' ? 'คง SFX ไว้' : 'ลบทั้งหมด + SFX'}</span>
          </button>
          </div>
        </div>
      </div>

      {/* Selected hint pill (top-right inside workspace) */}
      {selectedBlock && (
        <div className="hidden xl:flex items-center gap-2 absolute top-12 right-3 px-2.5 py-1 rounded-lg bg-[#181B24]/85 border border-[#2A3042] text-[10px] text-[#94A0B8] pointer-events-none">
          <span>ดับเบิลคลิกเพื่อแก้ข้อความ</span>
          <span>•</span>
          <span>Ctrl+D ทำสำเนา</span>
          <span>•</span>
          <span>Delete ลบ</span>
        </div>
      )}
    </main>
  );
};
