import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  Download,
  Eraser,
  FileArchive,
  FileText,
  ImageDown,
  KeyRound,
  Languages,
  Layers,
  Redo2,
  ScanText,
  Sparkles,
  Undo2,
  UnfoldVertical,
  Wand2,
} from 'lucide-react';
import type { MangaPage, PipelineProgress, ReadingDirection } from '../types/studio';

interface HeaderBarProps {
  readingDirection: ReadingDirection;
  onChangeReadingDirection: (dir: ReadingDirection) => void;
  hasPages: boolean;
  activePage: MangaPage | null;
  hasApiKey: boolean;
  apiKeyCount?: number;
  canUndo: boolean;
  canRedo: boolean;
  progress: PipelineProgress;
  onUndo: () => void;
  onRedo: () => void;
  onRunDetectAll: () => void;
  onRunCleanAll: () => void;
  onRunTranslateAll: () => void;
  onRunAutoAll: () => void;
  onOpenSettings: () => void;
  onExportPage: (format: 'png' | 'webp') => void;
  onExportPagePsd: () => void;
  onExportZip: (format: 'png' | 'webp') => void;
  onExportBatchPsdZip: () => void;
  onExportPdf: () => void;
  onExportStitch: () => void;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  readingDirection,
  onChangeReadingDirection,
  hasPages,
  activePage,
  hasApiKey,
  apiKeyCount = 0,
  canUndo,
  canRedo,
  progress,
  onUndo,
  onRedo,
  onRunDetectAll,
  onRunCleanAll,
  onRunTranslateAll,
  onRunAutoAll,
  onOpenSettings,
  onExportPage,
  onExportPagePsd,
  onExportZip,
  onExportBatchPsdZip,
  onExportPdf,
  onExportStitch,
}) => {
  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const busy = progress.active;

  return (
    <header className="shrink-0 bg-[#181B24] border-b border-[#2A3042] px-2 py-1.5 lg:h-14 lg:py-0 lg:px-3.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-0 select-none z-30">
      {/* Left: Brand & Reading Direction */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
            <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-white" />
          </div>
          <div className="leading-tight">
            <h1 className="text-[12px] sm:text-[13px] font-bold tracking-tight text-white whitespace-nowrap">
              PlaeStudio <span className="text-indigo-400">AI</span>
            </h1>
            <p className="text-[10px] text-[#7D8AA5] hidden sm:block">สตูดิโอแปลมังงะ &amp; มังฮวา</p>
          </div>
        </div>

        <div className="h-6 w-px bg-[#2A3042] hidden md:block" />

        {/* Mobile reading direction pill */}
        <button
          id="btn-dir-toggle-mobile"
          onClick={() => onChangeReadingDirection(readingDirection === 'rtl' ? 'ltr' : 'rtl')}
          className="lg:hidden h-7 px-2 rounded-md bg-[#0F1117] border border-[#2A3042] text-[10px] font-medium text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
          title="สลับทิศทางการอ่าน (มังงะ / มังฮวา)"
        >
          <ArrowLeftRight className="w-3 h-3 text-indigo-400" />
          <span>{readingDirection === 'rtl' ? 'มังงะ R→L' : 'มังฮวา L→R'}</span>
        </button>

        {/* Desktop reading direction toggle */}
        <div
          className="hidden lg:flex items-center bg-[#0F1117] border border-[#2A3042] rounded-lg p-0.5 text-[11px]"
          title="ทิศทางการอ่านสำหรับการเรียงลำดับบอลลูน OCR"
        >
          <button
            id="btn-dir-rtl"
            onClick={() => onChangeReadingDirection('rtl')}
            className={`px-2.5 py-1 rounded-md font-medium transition-all flex items-center gap-1 cursor-pointer ${
              readingDirection === 'rtl'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-[#94A0B8] hover:text-white'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3" />
            มังงะ ขวา→ซ้าย
          </button>
          <button
            id="btn-dir-ltr"
            onClick={() => onChangeReadingDirection('ltr')}
            className={`px-2.5 py-1 rounded-md font-medium transition-all flex items-center gap-1 cursor-pointer ${
              readingDirection === 'ltr'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-[#94A0B8] hover:text-white'
            }`}
          >
            มังฮวา ซ้าย→ขวา
          </button>
        </div>

        {/* API Key status pill */}
        <button
          id="btn-api-status"
          onClick={onOpenSettings}
          className={`inline-flex items-center gap-1.5 h-7 px-2 xl:px-2.5 rounded-full text-[10px] font-medium border transition-colors cursor-pointer shrink-0 ${
            hasApiKey
              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/20'
              : 'bg-amber-500/12 border-amber-500/35 text-amber-300 hover:bg-amber-500/20'
          }`}
          title="คลิกเพื่อตั้งค่า Gemini API Key และโมเดล"
        >
          <span className={`w-1.5 h-1.5 rounded-full xl:hidden ${hasApiKey ? 'bg-emerald-400' : 'bg-amber-400'}`} />
          <KeyRound className="w-3 h-3 hidden xl:block" />
          <span className="xl:hidden">{hasApiKey ? `API (${Math.max(1, apiKeyCount)})` : 'API'}</span>
          <span className="hidden xl:inline">
            {hasApiKey
              ? `เชื่อมต่อ Gemini (${Math.max(1, apiKeyCount)} คีย์ • โควต้าชิลด์)`
              : 'โหมด Local ฟรี / ใส่ API Key'}
          </span>
        </button>
      </div>

      {/* Center: 5-Step Pipeline Action Buttons */}
      <div className="order-3 w-full md:order-none md:w-auto pt-1.5 mt-1 border-t border-[#232838] md:border-0 md:pt-0 md:mt-0 grid grid-cols-4 gap-1 md:flex md:items-center md:gap-1.5">
        <button
          id="btn-step-detect"
          disabled={!hasPages || busy}
          onClick={onRunDetectAll}
          className="h-7 md:h-8 px-1.5 md:px-2.5 rounded-lg bg-[#222736] hover:bg-[#2B3245] disabled:opacity-40 disabled:cursor-not-allowed border border-[#323A52] text-[10px] md:text-[11px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1 md:gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          title="ตรวจจับกล่องข้อความและดึง OCR ทุกหน้า"
        >
          <ScanText className="w-3 h-3 md:w-3.5 md:h-3.5 text-indigo-400 shrink-0" />
          <span className="sm:hidden">1. OCR</span>
          <span className="hidden sm:inline">1. ดึงข้อความ</span>
        </button>

        <button
          id="btn-step-clean"
          disabled={!hasPages || busy}
          onClick={onRunCleanAll}
          className="h-7 md:h-8 px-1.5 md:px-2.5 rounded-lg bg-[#222736] hover:bg-[#2B3245] disabled:opacity-40 disabled:cursor-not-allowed border border-[#323A52] text-[10px] md:text-[11px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1 md:gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          title="ลบข้อความและคลีนพื้นหลังทุกหน้า"
        >
          <Eraser className="w-3 h-3 md:w-3.5 md:h-3.5 text-sky-400 shrink-0" />
          <span className="sm:hidden">2. คลีน</span>
          <span className="hidden sm:inline">2. คลีนภาพ</span>
        </button>

        <button
          id="btn-step-translate"
          disabled={!hasPages || busy}
          onClick={onRunTranslateAll}
          className="h-7 md:h-8 px-1.5 md:px-2.5 rounded-lg bg-[#222736] hover:bg-[#2B3245] disabled:opacity-40 disabled:cursor-not-allowed border border-[#323A52] text-[10px] md:text-[11px] font-medium text-[#E2E8F0] inline-flex items-center justify-center gap-1 md:gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
          title="แปลทั้งตอนต่อเนื่องแบบรู้บริบทและอิงคลังคำศัพท์"
        >
          <Languages className="w-3 h-3 md:w-3.5 md:h-3.5 text-violet-400 shrink-0" />
          <span className="sm:hidden">3. แปล</span>
          <span className="hidden sm:inline">3. แปลทั้งตอน</span>
        </button>

        <button
          id="btn-auto-all"
          disabled={!hasPages || busy}
          onClick={onRunAutoAll}
          className="h-7 md:h-8 px-1.5 md:px-3 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[10px] md:text-[11px] font-semibold inline-flex items-center justify-center gap-1 md:gap-1.5 whitespace-nowrap shadow-md shadow-indigo-600/25 transition-all cursor-pointer"
          title="รันครบทุกขั้นตอน: ดึงข้อความ → คลีนภาพ → แปลทั้งตอน → จัดฟอนต์"
        >
          <Wand2 className="w-3 h-3 md:w-3.5 md:h-3.5 shrink-0" />
          <span className="sm:hidden">แปลครบจบ</span>
          <span className="hidden sm:inline">แปลครบจบในคลิกเดียว</span>
        </button>
      </div>

      {/* Right: Undo/Redo + Export Menu */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-auto md:ml-0">
        <div className="flex items-center bg-[#0F1117] border border-[#2A3042] rounded-lg p-0.5">
          <button
            id="btn-undo"
            disabled={!canUndo}
            onClick={onUndo}
            className="w-6.5 h-6.5 sm:w-7 sm:h-7 rounded-md flex items-center justify-center text-[#94A0B8] hover:text-white hover:bg-[#222736] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="ย้อนกลับ (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            id="btn-redo"
            disabled={!canRedo}
            onClick={onRedo}
            className="w-6.5 h-6.5 sm:w-7 sm:h-7 rounded-md flex items-center justify-center text-[#94A0B8] hover:text-white hover:bg-[#222736] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            title="ทำซ้ำ (Ctrl+Shift+Z)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="relative" ref={menuRef}>
          <button
            id="btn-export-menu"
            disabled={!hasPages || busy}
            onClick={() => setExportOpen((o) => !o)}
            className="h-7 sm:h-8 px-2 sm:px-3 rounded-lg bg-[#252A3B] hover:bg-[#2F364C] disabled:opacity-40 disabled:cursor-not-allowed border border-[#3A4259] text-[10.5px] sm:text-[11px] font-semibold text-white inline-flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>ส่งออก</span>
            <ChevronDown className="w-3 h-3 text-[#94A0B8]" />
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-[min(18.5rem,calc(100vw-1rem))] max-h-[72dvh] overflow-y-auto rounded-xl bg-[#1C202C] border border-[#323A52] shadow-2xl p-1.5 z-50">
              <div className="px-2.5 py-1.5 text-[10px] font-semibold text-[#7D8AA5] uppercase tracking-wider">
                หน้าปัจจุบัน
              </div>
              <button
                id="export-page-png"
                disabled={!activePage}
                onClick={() => {
                  setExportOpen(false);
                  onExportPage('png');
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-indigo-500/20 hover:text-white transition-colors text-left cursor-pointer disabled:opacity-40"
              >
                <ImageDown className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-medium">ดาวน์โหลดหน้านี้ (.PNG)</div>
                  <div className="text-[10px] text-[#8390AA]">ความละเอียดต้นฉบับ คมชัดสูงสุด</div>
                </div>
              </button>
              <button
                id="export-page-webp"
                disabled={!activePage}
                onClick={() => {
                  setExportOpen(false);
                  onExportPage('webp');
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-indigo-500/20 hover:text-white transition-colors text-left cursor-pointer disabled:opacity-40"
              >
                <ImageDown className="w-4 h-4 text-sky-400 shrink-0" />
                <div>
                  <div className="font-medium">ดาวน์โหลดหน้านี้ (.WEBP)</div>
                  <div className="text-[10px] text-[#8390AA]">ไฟล์เล็ก โหลดไว เหมาะกับเว็บ</div>
                </div>
              </button>
              <button
                id="export-page-psd"
                disabled={!activePage}
                onClick={() => {
                  setExportOpen(false);
                  onExportPagePsd();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-indigo-500/20 hover:text-white transition-colors text-left cursor-pointer disabled:opacity-40"
              >
                <Layers className="w-4 h-4 text-blue-400 shrink-0" />
                <div>
                  <div className="font-medium">ส่งออกเป็น PSD แยกเลเยอร์ (Photoshop)</div>
                  <div className="text-[10px] text-[#8390AA]">
                    Original (ซ่อน) / Cleaned / Thai Typography (.PSD)
                  </div>
                </div>
              </button>

              <div className="my-1 border-t border-[#2A3042]" />
              <div className="px-2.5 py-1.5 text-[10px] font-semibold text-[#7D8AA5] uppercase tracking-wider">
                ส่งออกทั้งตอน ({activePage ? 'เรียงลำดับแล้ว' : 'Batch'})
              </div>
              <button
                id="export-batch-pdf"
                onClick={() => {
                  setExportOpen(false);
                  onExportPdf();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-indigo-500/20 hover:text-white transition-colors text-left cursor-pointer"
              >
                <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                <div>
                  <div className="font-medium">ส่งออกเป็น PDF รวมทุกหน้า (Export as PDF)</div>
                  <div className="text-[10px] text-[#8390AA]">รวมทุกหน้าเรียงลำดับเป็นไฟล์ .PDF อ่านง่าย</div>
                </div>
              </button>
              <button
                id="export-batch-psd-zip"
                onClick={() => {
                  setExportOpen(false);
                  onExportBatchPsdZip();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-indigo-500/20 hover:text-white transition-colors text-left cursor-pointer"
              >
                <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
                <div>
                  <div className="font-medium">ส่งออกเป็น PSD แยกเลเยอร์ทุกหน้า (.ZIP)</div>
                  <div className="text-[10px] text-[#8390AA]">รวมไฟล์ .PSD แยกเลเยอร์ครบทุกหน้าใน ZIP</div>
                </div>
              </button>
              <button
                id="export-batch-zip"
                onClick={() => {
                  setExportOpen(false);
                  onExportZip('png');
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-indigo-500/20 hover:text-white transition-colors text-left cursor-pointer"
              >
                <FileArchive className="w-4 h-4 text-indigo-400 shrink-0" />
                <div>
                  <div className="font-medium">ส่งออกทุกหน้าเป็น .ZIP (PNG)</div>
                  <div className="text-[10px] text-[#8390AA]">รวมทุกหน้าเรียง 001, 002, ...</div>
                </div>
              </button>
              <button
                id="export-stitch-manhwa"
                onClick={() => {
                  setExportOpen(false);
                  onExportStitch();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-indigo-500/20 hover:text-white transition-colors text-left cursor-pointer"
              >
                <UnfoldVertical className="w-4 h-4 text-violet-400 shrink-0" />
                <div>
                  <div className="font-medium">ต่อภาพยาว Manhwa (.PNG)</div>
                  <div className="text-[10px] text-[#8390AA]">รวมทุกหน้าเป็นภาพแนวตั้งไฟล์เดียว</div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
