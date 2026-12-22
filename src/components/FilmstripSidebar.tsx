import React, { useRef } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Loader2,
  Plus,
  RotateCcw,
  Scissors,
  ScrollText,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { MangaPage } from '../types/studio';

interface FilmstripSidebarProps {
  pages: MangaPage[];
  activePageId: string | null;
  autoSliceEnabled: boolean;
  sliceHeight: number;
  isBusy: boolean;
  onSelectPage: (id: string) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onLoadSampleManga: () => void;
  onLoadSampleManhwa: () => void;
  onMovePage: (index: number, delta: -1 | 1) => void;
  onDeletePage: (id: string) => void;
  onSlicePageManually: (id: string) => void;
  onRetryPage: (page: MangaPage) => void;
  onToggleAutoSlice: (val: boolean) => void;
  onCloseMobile?: () => void;
}

function getStatusBadge(page: MangaPage) {
  if (page.status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/35 text-[9px] font-medium">
        <Loader2 className="w-2.5 h-2.5 animate-spin" />
        กำลังทำ
      </span>
    );
  }
  if (page.status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35 text-[9px] font-medium">
        <AlertTriangle className="w-2.5 h-2.5" />
        ผิดพลาด
      </span>
    );
  }
  if (page.hasTranslated) {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[9px] font-medium">
        <CheckCircle2 className="w-2.5 h-2.5" />
        แปลแล้ว
      </span>
    );
  }
  if (page.hasCleaned) {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/35 text-[9px] font-medium">
        <Sparkles className="w-2.5 h-2.5" />
        คลีนแล้ว
      </span>
    );
  }
  if (page.hasDetected) {
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[9px] font-medium">
        OCR {page.blocks.length}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[#252A3B] text-[#8390AA] border border-[#323A52] text-[9px] font-medium">
      ยังไม่ทำ
    </span>
  );
}

export const FilmstripSidebar: React.FC<FilmstripSidebarProps> = ({
  pages,
  activePageId,
  autoSliceEnabled,
  sliceHeight,
  isBusy,
  onSelectPage,
  onUploadFiles,
  onLoadSampleManga,
  onLoadSampleManhwa,
  onMovePage,
  onDeletePage,
  onSlicePageManually,
  onRetryPage,
  onToggleAutoSlice,
  onCloseMobile,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <aside className="w-full lg:w-60 shrink-0 bg-[#181B24] border-r border-[#2A3042] flex flex-col h-full select-none">
      {/* Mobile Drawer Header */}
      <div className="lg:hidden flex items-center justify-between px-3 py-2.5 border-b border-[#2A3042] bg-[#141720] shrink-0">
        <span className="text-xs font-semibold text-white">รายการหน้าการ์ตูน ({pages.length})</span>
        <button
          id="btn-close-mobile-pages"
          onClick={onCloseMobile}
          className="w-7 h-7 rounded-lg bg-[#222736] border border-[#323A52] flex items-center justify-center text-[#94A0B8] hover:text-white cursor-pointer"
          title="ปิด"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {/* Top Actions */}
      <div className="p-3 border-b border-[#2A3042] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#C6CFE2]">
            หน้าทั้งหมด ({pages.length})
          </span>
          <button
            id="btn-toggle-autoslice-sidebar"
            onClick={() => onToggleAutoSlice(!autoSliceEnabled)}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border transition-colors cursor-pointer ${
              autoSliceEnabled
                ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                : 'bg-[#1E2230] border-[#2A3042] text-[#7D8AA5]'
            }`}
            title={`ตัดภาพมังฮวายาวอัตโนมัติทุก ~${sliceHeight}px`}
          >
            <Scissors className="w-2.5 h-2.5" />
            ตัดยาว {autoSliceEnabled ? 'เปิด' : 'ปิด'}
          </button>
        </div>

        <label
          id="btn-add-files"
          className={`relative overflow-hidden w-full h-9 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer ${
            isBusy ? 'opacity-40 pointer-events-none' : ''
          }`}
        >
          <input
            id="input-sidebar-upload"
            ref={fileInputRef}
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
                onCloseMobile?.();
              }
            }}
          />
          <Plus className="w-4 h-4 pointer-events-none" />
          <span className="pointer-events-none">เพิ่มรูป / PDF / .ZIP</span>
        </label>

        {/* Quick Sample Loaders */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            id="btn-sample-manga-side"
            disabled={isBusy}
            onClick={() => {
              onLoadSampleManga();
              onCloseMobile?.();
            }}
            className="h-7 rounded-md bg-[#1E2230] hover:bg-[#272D40] border border-[#2A3042] text-[10px] text-[#C6CFE2] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
            title="โหลดตัวอย่างมังงะญี่ปุ่น (R→L)"
          >
            <BookOpen className="w-3 h-3 text-indigo-400" />
            มังงะตัวอย่าง
          </button>
          <button
            id="btn-sample-manhwa-side"
            disabled={isBusy}
            onClick={() => {
              onLoadSampleManhwa();
              onCloseMobile?.();
            }}
            className="h-7 rounded-md bg-[#1E2230] hover:bg-[#272D40] border border-[#2A3042] text-[10px] text-[#C6CFE2] inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40"
            title="โหลดตัวอย่างมังฮวาภาพยาว 800×2880px (ทดสอบตัดภาพอัตโนมัติ)"
          >
            <ScrollText className="w-3 h-3 text-violet-400" />
            มังฮวายาว
          </button>
        </div>
      </div>

      {/* Scrollable Thumbnail Filmstrip */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {pages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-3 py-8 text-[#6E7A94]">
            <BookOpen className="w-7 h-7 mb-2 opacity-40" />
            <p className="text-[11px] font-medium text-[#94A0B8]">ยังไม่มีหน้าการ์ตูน</p>
            <p className="text-[10px] mt-1 leading-relaxed">
              ลากไฟล์ภาพ JPG, PNG, WEBP, .PDF หรือ .ZIP มาวาง หรือกดโหลดตัวอย่างด้านบน
            </p>
          </div>
        ) : (
          pages.map((page, index) => {
            const isActive = page.id === activePageId;
            return (
              <div
                key={page.id}
                onClick={() => {
                  onSelectPage(page.id);
                  onCloseMobile?.();
                }}
                className={`group rounded-xl p-2 border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#22273A] border-indigo-500/80 shadow-md shadow-indigo-900/20'
                    : 'bg-[#1D212E] border-[#2A3042] hover:border-[#3E4761]'
                }`}
              >
                <div className="flex gap-2.5 items-start">
                  {/* Thumbnail */}
                  <div className="relative w-14 h-20 rounded-md overflow-hidden bg-[#0F1117] border border-[#2A3042] shrink-0">
                    <img
                      src={page.cleanedUrl || page.originalUrl}
                      alt={page.name}
                      className="w-full h-full object-cover object-top"
                      loading="lazy"
                    />
                    <span className="absolute top-1 left-1 px-1 rounded bg-black/75 text-[9px] font-semibold text-white">
                      {index + 1}
                    </span>
                    {page.sliceIndex && page.sliceTotal && (
                      <span className="absolute bottom-1 right-1 px-1 rounded bg-violet-600/90 text-[8px] font-semibold text-white">
                        {page.sliceIndex}/{page.sliceTotal}
                      </span>
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between min-h-[5rem]">
                    <div>
                      <p
                        className="text-[11px] font-medium text-[#E8ECF5] truncate"
                        title={page.name}
                      >
                        {page.name}
                      </p>
                      <p className="text-[9.5px] text-[#7D8AA5] mt-0.5 tabular-nums">
                        {page.width} × {page.height} px
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 mt-1.5">
                      {getStatusBadge(page)}
                      {page.hasDetected && (
                        <span className="text-[9px] text-[#7D8AA5]">
                          {page.blocks.length} กล่อง
                        </span>
                      )}
                    </div>

                    {/* Error retry or manual slice */}
                    <div className="flex items-center justify-between mt-1.5 gap-1">
                      <div className="flex items-center gap-0.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onMovePage(index, -1);
                          }}
                          disabled={index === 0 || isBusy}
                          className="p-1 rounded hover:bg-[#30374F] text-[#7D8AA5] hover:text-white disabled:opacity-25 cursor-pointer"
                          title="เลื่อนขึ้น"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onMovePage(index, 1);
                          }}
                          disabled={index === pages.length - 1 || isBusy}
                          className="p-1 rounded hover:bg-[#30374F] text-[#7D8AA5] hover:text-white disabled:opacity-25 cursor-pointer"
                          title="เลื่อนลง"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        {page.isTallOriginal && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onSlicePageManually(page.id);
                            }}
                            disabled={isBusy}
                            className="p-1 rounded bg-violet-500/15 hover:bg-violet-500/30 text-violet-300 cursor-pointer"
                            title="ตัดภาพยาวหน้านี้เป็นท่อนๆ"
                          >
                            <Scissors className="w-3 h-3" />
                          </button>
                        )}
                        {page.status === 'error' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onRetryPage(page);
                            }}
                            disabled={isBusy}
                            className="p-1 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                            title="ลองใหม่หน้านี้"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePage(page.id);
                        }}
                        disabled={isBusy}
                        className="p-1 rounded hover:bg-rose-500/20 text-[#6E7A94] hover:text-rose-400 opacity-70 group-hover:opacity-100 transition-opacity cursor-pointer"
                        title="ลบหน้านี้"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
