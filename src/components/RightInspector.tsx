import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BookMarked,
  CopyCheck,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  Italic,
  KeyRound,
  Maximize,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
  Type,
  Zap,
} from 'lucide-react';
import type {
  BlockStyle,
  GlossaryEntry,
  MangaPage,
  RightTab,
  StudioSettings,
  TextBlock,
  ThaiFontFamily,
} from '../types/studio';
import {
  CATEGORY_META,
  IMAGE_MODEL_OPTIONS,
  SOURCE_LANGUAGES,
  TEXT_MODEL_OPTIONS,
  THAI_FONTS,
  TONE_PRESETS,
} from '../types/studio';
import { getCleaningPrompt } from '../services/geminiCore';
import { autoFitBlockFontSize } from '../utils/thaiTypography';

interface RightInspectorProps {
  activeTab: RightTab;
  onChangeTab: (tab: RightTab) => void;
  page: MangaPage | null;
  selectedBlockId: string | null;
  settings: StudioSettings;
  hasServerKey: boolean;
  glossary: GlossaryEntry[];
  onSelectBlock: (id: string) => void;
  onUpdateBlock: (blockId: string, patch: Partial<TextBlock>, commitHistory?: boolean) => void;
  onUpdateBlockStyle: (blockId: string, stylePatch: Partial<BlockStyle>) => void;
  onApplyStyleToAll: (sourceBlock: TextBlock) => void;
  onAutoFitBlock: (blockId: string) => void;
  onAutoFitAllInPage: () => void;
  onDeleteBlock: (blockId: string) => void;
  onRecleanSingleBlock: (blockId: string, modeOverride?: 'patch' | 'diffusion') => void;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  onAddGlossaryEntry: (source: string, target: string, note?: string) => void;
  onUpdateGlossaryEntry: (id: string, patch: Partial<GlossaryEntry>) => void;
  onDeleteGlossaryEntry: (id: string) => void;
  onCloseMobile?: () => void;
  mobileSheetTall?: boolean;
  onToggleMobileSheetTall?: () => void;
}

export const RightInspector: React.FC<RightInspectorProps> = ({
  activeTab,
  onChangeTab,
  page,
  selectedBlockId,
  settings,
  hasServerKey,
  glossary,
  onSelectBlock,
  onUpdateBlock,
  onUpdateBlockStyle,
  onApplyStyleToAll,
  onAutoFitBlock,
  onAutoFitAllInPage,
  onDeleteBlock,
  onRecleanSingleBlock,
  onUpdateSettings,
  onAddGlossaryEntry,
  onUpdateGlossaryEntry,
  onDeleteGlossaryEntry,
  onCloseMobile,
  mobileSheetTall,
  onToggleMobileSheetTall,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [newSrc, setNewSrc] = useState('');
  const [newTgt, setNewTgt] = useState('');
  const [newNote, setNewNote] = useState('');

  const selectedBlock = page?.blocks.find((b) => b.id === selectedBlockId) ?? null;

  const handleAddGlossary = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSrc.trim() || !newTgt.trim()) return;
    onAddGlossaryEntry(newSrc.trim(), newTgt.trim(), newNote.trim() || undefined);
    setNewSrc('');
    setNewTgt('');
    setNewNote('');
  };

  return (
    <aside className="w-full lg:w-80 shrink-0 bg-[#181B24] border-l border-[#2A3042] flex flex-col h-full">
      {/* Mobile Bottom Sheet Handle & Controls */}
      <div className="lg:hidden flex items-center justify-between px-3 py-1.5 bg-[#141720] border-b border-[#2A3042] shrink-0">
        <button
          id="btn-toggle-sheet-height"
          onClick={onToggleMobileSheetTall}
          className="px-2 py-1 rounded-md bg-[#222736] border border-[#323A52] text-[10px] font-medium text-[#CBD5E1] cursor-pointer"
        >
          {mobileSheetTall ? 'ครึ่งจอ' : 'เต็มจอ'}
        </button>
        <div className="w-10 h-1 rounded-full bg-[#3A4259]" />
        <button
          id="btn-close-mobile-inspector"
          onClick={onCloseMobile}
          className="px-2 py-1 rounded-md bg-[#222736] border border-[#323A52] text-[10px] font-medium text-[#CBD5E1] hover:text-white cursor-pointer"
        >
          ดูแคนวาส ×
        </button>
      </div>
      {/* 3-Tab Header */}
      <div className="grid grid-cols-3 border-b border-[#2A3042] bg-[#141720] p-1 gap-1 shrink-0 select-none">
        <button
          id="tab-script"
          onClick={() => onChangeTab('script')}
          className={`h-8 rounded-lg text-[10.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            activeTab === 'script'
              ? 'bg-[#252A3B] text-white shadow-sm border border-[#363E57]'
              : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          คำแปล
        </button>
        <button
          id="tab-style"
          onClick={() => onChangeTab('style')}
          className={`h-8 rounded-lg text-[10.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            activeTab === 'style'
              ? 'bg-[#252A3B] text-white shadow-sm border border-[#363E57]'
              : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          ฟอนต์
        </button>
        <button
          id="tab-settings"
          onClick={() => onChangeTab('settings')}
          className={`h-8 rounded-lg text-[10.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-[#252A3B] text-white shadow-sm border border-[#363E57]'
              : 'text-[#8390AA] hover:text-white'
          }`}
        >
          <Settings2 className="w-3.5 h-3.5" />
          ตั้งค่า &amp; ศัพท์
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-3">
        {/* ================= TAB 1: SCRIPT ================= */}
        {activeTab === 'script' && (
          <>
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#E2E8F0]">
                รายการคำแปล ({page?.blocks.length ?? 0})
              </h2>
              {page && page.blocks.length > 0 && (
                <button
                  id="btn-autofit-all-script"
                  onClick={onAutoFitAllInPage}
                  className="text-[10px] px-2 py-1 rounded-md bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/30 inline-flex items-center gap-1 cursor-pointer"
                  title="ปรับขนาดฟอนต์ไทยให้พอดีกรอบทุกกล่องในหน้านี้"
                >
                  <Maximize className="w-3 h-3" />
                  Auto-Fit ทั้งหน้า
                </button>
              )}
            </div>

            {!page || page.blocks.length === 0 ? (
              <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-5 text-center text-[#7D8AA5]">
                <FileText className="w-6 h-6 mx-auto mb-2 opacity-40" />
                <p className="text-[11px] font-medium text-[#A4B0C7]">ยังไม่มีกล่องข้อความ</p>
                <p className="text-[10px] mt-1 leading-relaxed">
                  กดปุ่ม &ldquo;1. ดึงข้อความ&rdquo; หรือ &ldquo;แปลครบจบในคลิกเดียว&rdquo; ด้านบน เพื่อตรวจจับบอลลูนและแปลภาษาไทย
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {page.blocks.map((block, idx) => {
                  const isSelected = block.id === selectedBlockId;
                  const meta = CATEGORY_META[block.category];
                  return (
                    <div
                      key={block.id}
                      onClick={() => onSelectBlock(block.id)}
                      className={`rounded-xl border p-2.5 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#22283A] border-indigo-500/80 shadow-md'
                          : 'bg-[#1D212E] border-[#2A3042] hover:border-[#3E4761]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded bg-[#141720] border border-[#30374F] text-[10px] font-bold text-[#C6CFE2] inline-flex items-center justify-center">
                            {idx + 1}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-medium ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onAutoFitBlock(block.id);
                            }}
                            className="p-1 rounded hover:bg-[#30374F] text-[#8390AA] hover:text-indigo-300 cursor-pointer"
                            title="Auto-Fit ฟอนต์"
                          >
                            <Maximize className="w-3 h-3" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteBlock(block.id);
                            }}
                            className="p-1 rounded hover:bg-rose-500/20 text-[#8390AA] hover:text-rose-400 cursor-pointer"
                            title="ลบกล่องนี้"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {block.originalText && (
                        <div className="text-[10.5px] text-[#8E9BB5] bg-[#141720] rounded-md px-2 py-1.5 mb-1.5 leading-relaxed select-text">
                          {block.originalText}
                        </div>
                      )}

                      <textarea
                        rows={Math.min(4, Math.max(2, block.translatedText.split('\n').length))}
                        value={block.translatedText}
                        onClick={(e) => e.stopPropagation()}
                        onFocus={() => onSelectBlock(block.id)}
                        onChange={(e) => {
                          const nextText = e.target.value;
                          const nextSize = autoFitBlockFontSize(block, nextText);
                          onUpdateBlock(
                            block.id,
                            {
                              translatedText: nextText,
                              style: { ...block.style, fontSize: nextSize },
                            },
                            false
                          );
                        }}
                        placeholder="คำแปลภาษาไทย..."
                        className="w-full rounded-md bg-[#0F1117] border border-[#2F374E] focus:border-indigo-500 focus:outline-none px-2 py-1.5 text-xs text-white leading-relaxed resize-y"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ================= TAB 2: STYLE ================= */}
        {activeTab === 'style' && (
          <>
            {!selectedBlock ? (
              <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-6 text-center text-[#7D8AA5]">
                <Type className="w-6 h-6 mx-auto mb-2 opacity-40" />
                <p className="text-[11px] font-medium text-[#A4B0C7]">
                  เลือกกล่องข้อความบนแคนวาส
                </p>
                <p className="text-[10px] mt-1 leading-relaxed">
                  คลิกที่ข้อความใดก็ได้เพื่อปรับฟอนต์ไทย สี ขอบตัวอักษร เงา และจัดขนาดอัตโนมัติ
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Apply to all CTA */}
                <button
                  id="btn-apply-style-all"
                  onClick={() => onApplyStyleToAll(selectedBlock)}
                  className="w-full h-9 rounded-lg bg-gradient-to-r from-indigo-600/90 to-violet-600/90 hover:from-indigo-500 hover:to-violet-500 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <CopyCheck className="w-3.5 h-3.5" />
                  ใช้สไตล์นี้กับทุกกล่องในหน้านี้
                </button>

                {/* Floating Text Toggle + Single-Block Re-Clean */}
                <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="checkbox-floating-text"
                      className="flex items-center gap-2 text-[11px] font-semibold text-[#E2E8F0] cursor-pointer select-none"
                    >
                      <input
                        id="checkbox-floating-text"
                        type="checkbox"
                        checked={selectedBlock.hasBubble === false}
                        onChange={(e) => {
                          const isFloating = e.target.checked;
                          onUpdateBlock(
                            selectedBlock.id,
                            {
                              hasBubble: !isFloating,
                              hasOutline: isFloating ? (selectedBlock.hasOutline ?? true) : selectedBlock.hasOutline,
                            },
                            true
                          );
                        }}
                        className="w-3.5 h-3.5 rounded border-[#3A4259] bg-[#0F1117] accent-indigo-500 cursor-pointer"
                      />
                      <span>ข้อความลอย (นอกบอลลูน)</span>
                    </label>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border ${
                        selectedBlock.hasBubble === false
                          ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
                          : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                      }`}
                    >
                      {selectedBlock.hasBubble === false ? 'ลอยบนภาพ' : 'ในบอลลูน'}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-[#2A3042] space-y-2">
                    <div className="text-[10px] font-semibold text-[#94A0B8] uppercase tracking-wider">
                      คลีนเฉพาะกล่องนี้
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[10.5px] mb-1">
                        <span className="text-[#94A0B8]">ขยายขอบขาวรอบตัวอักษร (Halo Expand)</span>
                        <span className="text-white font-semibold tabular-nums">
                          {selectedBlock.haloExpand ?? (selectedBlock.hasOutline ? 3 : 2)}px
                        </span>
                      </div>
                      <input
                        id="slider-halo-expand"
                        type="range"
                        min={0}
                        max={6}
                        step={1}
                        value={selectedBlock.haloExpand ?? (selectedBlock.hasOutline ? 3 : 2)}
                        onChange={(e) =>
                          onUpdateBlock(
                            selectedBlock.id,
                            { haloExpand: Number(e.target.value) },
                            false
                          )
                        }
                        className="w-full studio-slider"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        id="btn-reclean-single-block"
                        onClick={() => onRecleanSingleBlock(selectedBlock.id, 'patch')}
                        className="h-8 rounded-lg bg-violet-600/85 hover:bg-violet-500 text-white text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 shadow-sm transition-colors cursor-pointer"
                        title="ซ่อมลายฉากหลัง/สกรีนโทนด้วย Exemplar Patch Inpainting"
                      >
                        <Eraser className="w-3 h-3" />
                        คลีนใหม่ (Patch)
                      </button>
                      <button
                        id="btn-reclean-single-diffusion"
                        onClick={() => onRecleanSingleBlock(selectedBlock.id, 'diffusion')}
                        className="h-8 rounded-lg bg-[#252A3B] hover:bg-[#31384F] border border-[#38415A] text-[#E2E8F0] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                        title="เกลี่ยสีเรียบเหมาะกับบอลลูนหรือพื้นหลังไล่สี"
                      >
                        <Sparkles className="w-3 h-3 text-sky-400" />
                        คลีน (Diffusion)
                      </button>
                    </div>
                  </div>
                </div>

                {/* Font family */}
                <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-3 space-y-2.5">
                  <label className="block text-[10px] font-semibold text-[#94A0B8] uppercase tracking-wider">
                    ฟอนต์ภาษาไทย
                  </label>
                  <select
                    id="select-font-family"
                    value={selectedBlock.style.fontFamily}
                    onChange={(e) =>
                      onUpdateBlockStyle(selectedBlock.id, {
                        fontFamily: e.target.value as ThaiFontFamily,
                      })
                    }
                    className="w-full h-9 rounded-lg bg-[#0F1117] border border-[#323A52] px-2.5 text-xs text-white focus:border-indigo-500 focus:outline-none"
                    style={{
                      fontFamily: `"${selectedBlock.style.fontFamily}", "Noto Sans Thai", sans-serif`,
                    }}
                  >
                    {THAI_FONTS.map((f) => (
                      <option
                        key={f.id}
                        value={f.id}
                        style={{ fontFamily: `"${f.id}", sans-serif` }}
                      >
                        {f.label} — {f.desc}
                      </option>
                    ))}
                  </select>

                  {/* Font preview strip */}
                  <div
                    className="rounded-lg bg-[#0F1117] border border-[#2A3042] px-2.5 py-2 text-center text-sm text-white truncate"
                    style={{
                      fontFamily: `"${selectedBlock.style.fontFamily}", "Noto Sans Thai", sans-serif`,
                      fontWeight: selectedBlock.style.fontWeight,
                      fontStyle: selectedBlock.style.italic ? 'italic' : 'normal',
                    }}
                  >
                    {selectedBlock.translatedText.trim() || 'ตัวอย่างข้อความภาษาไทย'}
                  </div>

                  {/* Size + Auto-fit */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-[#94A0B8]">ขนาดตัวอักษร</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-white font-semibold tabular-nums">
                          {selectedBlock.style.fontSize}px
                        </span>
                        <button
                          onClick={() => onAutoFitBlock(selectedBlock.id)}
                          className="px-1.5 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 text-[9px] font-medium cursor-pointer"
                        >
                          Auto-Fit
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={96}
                      value={selectedBlock.style.fontSize}
                      onChange={(e) =>
                        onUpdateBlockStyle(selectedBlock.id, {
                          fontSize: Number(e.target.value),
                        })
                      }
                      className="w-full studio-slider"
                    />
                  </div>

                  {/* Weight, Italic, Alignment */}
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={selectedBlock.style.fontWeight}
                      onChange={(e) =>
                        onUpdateBlockStyle(selectedBlock.id, {
                          fontWeight: Number(e.target.value) as BlockStyle['fontWeight'],
                        })
                      }
                      className="h-8 rounded-lg bg-[#0F1117] border border-[#323A52] px-2 text-[11px] text-white"
                    >
                      <option value={400}>บาง (400)</option>
                      <option value={500}>ปกติ (500)</option>
                      <option value={600}>กึ่งหนา (600)</option>
                      <option value={700}>หนา (700)</option>
                      <option value={800}>หนาพิเศษ (800)</option>
                    </select>
                    <button
                      onClick={() =>
                        onUpdateBlockStyle(selectedBlock.id, {
                          italic: !selectedBlock.style.italic,
                        })
                      }
                      className={`h-8 rounded-lg border text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                        selectedBlock.style.italic
                          ? 'bg-indigo-600 border-indigo-400 text-white'
                          : 'bg-[#0F1117] border-[#323A52] text-[#94A0B8] hover:text-white'
                      }`}
                    >
                      <Italic className="w-3.5 h-3.5" />
                      ตัวเอียง
                    </button>
                  </div>

                  {/* Align */}
                  <div className="grid grid-cols-3 gap-1 bg-[#0F1117] p-0.5 rounded-lg border border-[#2A3042]">
                    {(
                      [
                        { id: 'left', icon: AlignLeft, label: 'ชิดซ้าย' },
                        { id: 'center', icon: AlignCenter, label: 'กึ่งกลาง' },
                        { id: 'right', icon: AlignRight, label: 'ชิดขวา' },
                      ] as const
                    ).map(({ id, icon: Icon, label }) => (
                      <button
                        key={id}
                        onClick={() => onUpdateBlockStyle(selectedBlock.id, { align: id })}
                        className={`h-7 rounded-md flex items-center justify-center gap-1 text-[10px] cursor-pointer ${
                          selectedBlock.style.align === id
                            ? 'bg-indigo-600 text-white'
                            : 'text-[#8390AA] hover:text-white'
                        }`}
                        title={label}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>

                  {/* Line height & Rotation */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <div className="flex justify-between text-[10px] text-[#94A0B8] mb-1">
                        <span>ระยะบรรทัด</span>
                        <span className="text-white tabular-nums">
                          {selectedBlock.style.lineHeight.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.9}
                        max={2}
                        step={0.05}
                        value={selectedBlock.style.lineHeight}
                        onChange={(e) =>
                          onUpdateBlockStyle(selectedBlock.id, {
                            lineHeight: Number(e.target.value),
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-[#94A0B8] mb-1">
                        <span>หมุน (องศา)</span>
                        <span className="text-white tabular-nums">
                          {selectedBlock.style.rotation}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        value={selectedBlock.style.rotation}
                        onChange={(e) =>
                          onUpdateBlockStyle(selectedBlock.id, {
                            rotation: Number(e.target.value),
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                  </div>
                </div>

                {/* Colors & Outline */}
                <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-3 space-y-2.5">
                  <label className="block text-[10px] font-semibold text-[#94A0B8] uppercase tracking-wider">
                    สีตัวอักษร &amp; ขอบ (Stroke)
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="flex items-center gap-2 bg-[#0F1117] border border-[#2A3042] rounded-lg p-1.5">
                      <input
                        type="color"
                        className="w-6 h-6 studio-color shrink-0"
                        value={selectedBlock.style.color}
                        onChange={(e) =>
                          onUpdateBlockStyle(selectedBlock.id, { color: e.target.value })
                        }
                      />
                      <div className="min-w-0">
                        <div className="text-[9px] text-[#7D8AA5]">สีข้อความ</div>
                        <div className="text-[10px] text-white font-mono truncate">
                          {selectedBlock.style.color}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 bg-[#0F1117] border border-[#2A3042] rounded-lg p-1.5">
                      <input
                        type="color"
                        className="w-6 h-6 studio-color shrink-0"
                        value={selectedBlock.style.strokeColor}
                        onChange={(e) =>
                          onUpdateBlockStyle(selectedBlock.id, { strokeColor: e.target.value })
                        }
                      />
                      <div className="min-w-0">
                        <div className="text-[9px] text-[#7D8AA5]">สีเส้นขอบ</div>
                        <div className="text-[10px] text-white font-mono truncate">
                          {selectedBlock.style.strokeColor}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-[10px] text-[#94A0B8] mb-1">
                      <span>ความหนาขอบ (Round Join)</span>
                      <span className="text-white tabular-nums">
                        {selectedBlock.style.strokeWidth}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={10}
                      step={0.5}
                      value={selectedBlock.style.strokeWidth}
                      onChange={(e) =>
                        onUpdateBlockStyle(selectedBlock.id, {
                          strokeWidth: Number(e.target.value),
                        })
                      }
                      className="w-full studio-slider"
                    />
                  </div>
                </div>

                {/* Shadow & Background Patch */}
                <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#E2E8F0]">
                      เงาตัวอักษร (Drop Shadow)
                    </span>
                    <button
                      onClick={() =>
                        onUpdateBlockStyle(selectedBlock.id, {
                          shadowEnabled: !selectedBlock.style.shadowEnabled,
                        })
                      }
                      className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer ${
                        selectedBlock.style.shadowEnabled ? 'bg-indigo-600' : 'bg-[#30374D]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                          selectedBlock.style.shadowEnabled ? 'left-[18px]' : 'left-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {selectedBlock.style.shadowEnabled && (
                    <div>
                      <div className="flex justify-between text-[10px] text-[#94A0B8] mb-1">
                        <span>ความฟุ้งเงา</span>
                        <span className="text-white tabular-nums">
                          {selectedBlock.style.shadowBlur}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={20}
                        value={selectedBlock.style.shadowBlur}
                        onChange={(e) =>
                          onUpdateBlockStyle(selectedBlock.id, {
                            shadowBlur: Number(e.target.value),
                          })
                        }
                        className="w-full studio-slider"
                      />
                    </div>
                  )}

                  <div className="border-t border-[#2A3042] pt-2.5 flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#E2E8F0]">
                      พื้นหลังทับข้อความ (Patch)
                    </span>
                    <button
                      onClick={() =>
                        onUpdateBlockStyle(selectedBlock.id, {
                          bgPatchEnabled: !selectedBlock.style.bgPatchEnabled,
                        })
                      }
                      className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer ${
                        selectedBlock.style.bgPatchEnabled ? 'bg-indigo-600' : 'bg-[#30374D]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                          selectedBlock.style.bgPatchEnabled ? 'left-[18px]' : 'left-0.5'
                        }`}
                      />
                    </button>
                  </div>

                  {selectedBlock.style.bgPatchEnabled && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          className="w-6 h-6 studio-color"
                          value={selectedBlock.style.bgPatchColor}
                          onChange={(e) =>
                            onUpdateBlockStyle(selectedBlock.id, {
                              bgPatchColor: e.target.value,
                            })
                          }
                        />
                        <div className="flex-1">
                          <div className="flex justify-between text-[10px] text-[#94A0B8] mb-0.5">
                            <span>ความทึบ</span>
                            <span>{Math.round(selectedBlock.style.bgPatchOpacity * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={selectedBlock.style.bgPatchOpacity}
                            onChange={(e) =>
                              onUpdateBlockStyle(selectedBlock.id, {
                                bgPatchOpacity: Number(e.target.value),
                              })
                            }
                            className="w-full studio-slider"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-[10px] text-[#94A0B8] mb-0.5">
                            มุมโค้ง ({selectedBlock.style.bgPatchRadius}px)
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={48}
                            value={selectedBlock.style.bgPatchRadius}
                            onChange={(e) =>
                              onUpdateBlockStyle(selectedBlock.id, {
                                bgPatchRadius: Number(e.target.value),
                              })
                            }
                            className="w-full studio-slider"
                          />
                        </div>
                        <div>
                          <div className="text-[10px] text-[#94A0B8] mb-0.5">
                            ขอบเผื่อ ({selectedBlock.style.bgPatchPadding}px)
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={24}
                            value={selectedBlock.style.bgPatchPadding}
                            onChange={(e) =>
                              onUpdateBlockStyle(selectedBlock.id, {
                                bgPatchPadding: Number(e.target.value),
                              })
                            }
                            className="w-full studio-slider"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* ================= TAB 3: SETTINGS & GLOSSARY ================= */}
        {activeTab === 'settings' && (
          <div className="space-y-3">
            {/* API Key & Models */}
            <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-white inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                  Gemini API Key
                </label>
                {hasServerKey && !settings.apiKey.trim() && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px]">
                    ใช้คีย์จากระบบ
                  </span>
                )}
              </div>

              <div className="relative">
                <input
                  id="input-gemini-key"
                  type={showKey ? 'text' : 'password'}
                  value={settings.apiKey}
                  onChange={(e) => onUpdateSettings({ apiKey: e.target.value })}
                  placeholder={hasServerKey ? 'เชื่อมต่อคีย์ระบบแล้ว (พิมพ์ทับได้)' : 'AIza...'}
                  className="w-full h-8 rounded-lg bg-[#0F1117] border border-[#323A52] focus:border-indigo-500 focus:outline-none pl-2.5 pr-8 text-[11px] text-white font-mono"
                />
                <button
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7D8AA5] hover:text-white cursor-pointer"
                  aria-label="แสดงหรือซ่อน API Key"
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className="text-[9.5px] text-[#7D8AA5] leading-relaxed">
                หากยังไม่ใส่คีย์ ระบบสามารถจับกรอบบอลลูน/คลีนภาพแบบ Local ฟรี 100% หรือรันหน้าตัวอย่างได้ทันที และคีย์จะเก็บไว้ในเครื่องของคุณเท่านั้น
              </p>

              {/* Quota-Shield Controls */}
              <div className="pt-2 border-t border-[#2A3042] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-semibold text-emerald-300">
                    ระบบป้องกันโควต้าเต็ม (Quota-Shield)
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 text-[9px] font-semibold">
                    {(() => {
                      const cnt = [settings.apiKey, settings.extraApiKeys]
                        .join('\n')
                        .split(/[\r\n,;]+/)
                        .map((s) => s.trim())
                        .filter((s, idx, arr) => s.length >= 12 && arr.indexOf(s) === idx).length;
                      const effective = cnt > 0 ? cnt : hasServerKey ? 1 : 0;
                      return effective > 0
                        ? `พร้อมสลับ: ${effective} คีย์ × 9 โมเดล`
                        : 'พร้อมโหมด Local ฟรี';
                    })()}
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="textarea-extra-api-keys"
                    className="block text-[9.5px] text-[#94A0B8] mb-1"
                  >
                    คีย์สำรองเพิ่มเติม (ใส่หลายคีย์ บรรทัดละ 1 คีย์ เพื่อสลับอัตโนมัติ)
                  </label>
                  <textarea
                    id="textarea-extra-api-keys"
                    rows={2}
                    value={settings.extraApiKeys}
                    onChange={(e) => onUpdateSettings({ extraApiKeys: e.target.value })}
                    placeholder={'AIza... (คีย์สำรองที่ 2)\nAIza... (คีย์สำรองที่ 3)'}
                    className="w-full rounded-lg bg-[#0F1117] border border-[#323A52] focus:border-emerald-500 focus:outline-none px-2.5 py-1.5 text-[10.5px] text-white font-mono resize-y"
                  />
                </div>

                <label
                  htmlFor="toggle-auto-wait-quota"
                  className="flex items-start gap-2 text-[10.5px] text-[#E2E8F0] cursor-pointer select-none"
                >
                  <input
                    id="toggle-auto-wait-quota"
                    type="checkbox"
                    checked={settings.autoWaitQuota}
                    onChange={(e) => onUpdateSettings({ autoWaitQuota: e.target.checked })}
                    className="mt-0.5 w-3.5 h-3.5 rounded border-[#3A4259] bg-[#0F1117] accent-emerald-500 cursor-pointer shrink-0"
                  />
                  <span>
                    <strong className="font-medium text-white">รอเวลาโควต้ารีเซ็ตอัตโนมัติ</strong>
                    <span className="block text-[9.5px] text-[#7D8AA5]">
                      ไม่เด้งหลุดเมื่อติด 429/503 — นับถอยหลังแล้วแปลต่อทันที
                    </span>
                  </span>
                </label>

                <label
                  htmlFor="toggle-single-pass"
                  className="flex items-start gap-2 text-[10.5px] text-[#E2E8F0] cursor-pointer select-none"
                >
                  <input
                    id="toggle-single-pass"
                    type="checkbox"
                    checked={settings.singlePassAutoAll}
                    onChange={(e) => onUpdateSettings({ singlePassAutoAll: e.target.checked })}
                    className="mt-0.5 w-3.5 h-3.5 rounded border-[#3A4259] bg-[#0F1117] accent-indigo-500 cursor-pointer shrink-0"
                  />
                  <span>
                    <strong className="font-medium text-white">ประหยัดโควต้า 2 เท่า (1-Pass)</strong>
                    <span className="block text-[9.5px] text-[#7D8AA5]">
                      ดึงข้อความ + แปลไทยในรอบเดียวเมื่อกดแปลครบจบ
                    </span>
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-[10px] text-[#94A0B8] mb-1">
                  โมเดล OCR &amp; แปลบริบท
                </label>
                <select
                  value={settings.textModel}
                  onChange={(e) =>
                    onUpdateSettings({ textModel: e.target.value as StudioSettings['textModel'] })
                  }
                  className="w-full h-8 rounded-lg bg-[#0F1117] border border-[#323A52] px-2 text-[11px] text-white"
                >
                  {TEXT_MODEL_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] text-[#94A0B8] mb-1">
                  โมเดลคลีนภาพ (Inpainting)
                </label>
                <select
                  value={settings.imageModel}
                  onChange={(e) =>
                    onUpdateSettings({
                      imageModel: e.target.value as StudioSettings['imageModel'],
                    })
                  }
                  className="w-full h-8 rounded-lg bg-[#0F1117] border border-[#323A52] px-2 text-[11px] text-white"
                >
                  {IMAGE_MODEL_OPTIONS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Translation & Preprocessing Options */}
            <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-3 space-y-2.5">
              <div className="text-[11px] font-semibold text-white">ตั้งค่าการแปล &amp; คลีนภาพ</div>

              <div>
                <label className="block text-[10px] text-[#94A0B8] mb-1">ภาษาต้นฉบับ</label>
                <select
                  id="select-source-lang"
                  value={settings.sourceLanguage}
                  onChange={(e) =>
                    onUpdateSettings({
                      sourceLanguage: e.target.value as StudioSettings['sourceLanguage'],
                    })
                  }
                  className="w-full h-8 rounded-lg bg-[#0F1117] border border-[#323A52] px-2 text-[11px] text-white"
                >
                  {SOURCE_LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] text-[#94A0B8] mb-1">
                  โทนภาษา &amp; แนวเรื่อง
                </label>
                <select
                  id="select-tone-preset"
                  value={settings.tonePreset}
                  onChange={(e) =>
                    onUpdateSettings({
                      tonePreset: e.target.value as StudioSettings['tonePreset'],
                    })
                  }
                  className="w-full h-8 rounded-lg bg-[#0F1117] border border-[#323A52] px-2 text-[11px] text-white"
                >
                  {TONE_PRESETS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <p className="text-[9.5px] text-[#7D8AA5] mt-1">
                  {TONE_PRESETS.find((t) => t.id === settings.tonePreset)?.subtitle}
                </p>
              </div>

              {/* Cleaning mode selector */}
              <div>
                <label className="block text-[10px] text-[#94A0B8] mb-1">โหมดคลีนภาพ</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => onUpdateSettings({ cleaningMode: 'ai' })}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      settings.cleaningMode === 'ai'
                        ? 'bg-sky-500/15 border-sky-500/50 text-sky-200'
                        : 'bg-[#0F1117] border-[#2A3042] text-[#8390AA]'
                    }`}
                  >
                    <div className="text-[10.5px] font-semibold flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      AI วาดพื้นหลัง
                    </div>
                    <div className="text-[9px] opacity-80 mt-0.5">เนียนสุดด้วย Nano Banana</div>
                  </button>
                  <button
                    onClick={() => onUpdateSettings({ cleaningMode: 'local' })}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      settings.cleaningMode === 'local'
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200'
                        : 'bg-[#0F1117] border-[#2A3042] text-[#8390AA]'
                    }`}
                  >
                    <div className="text-[10.5px] font-semibold flex items-center gap-1">
                      <Zap className="w-3 h-3" />
                      คลีนไว Local
                    </div>
                    <div className="text-[9px] opacity-80 mt-0.5">ฟรี 100% ไม่เสียโควต้า (บอลลูน + ซ่อมฉากหลัง)</div>
                  </button>
                </div>
              </div>

              {/* Cleaning Scope / Prompt selector */}
              <div>
                <label className="block text-[10px] text-[#94A0B8] mb-1">
                  ขอบเขตการลบข้อความ (Prompt คลีนภาพ)
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    id="btn-clean-scope-all"
                    onClick={() => onUpdateSettings({ cleaningScope: 'all' })}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      settings.cleaningScope === 'all'
                        ? 'bg-indigo-500/20 border-indigo-500/60 text-indigo-100'
                        : 'bg-[#0F1117] border-[#2A3042] text-[#8390AA] hover:text-white'
                    }`}
                  >
                    <div className="text-[10.5px] font-semibold">ลบทั้งหมด + SFX</div>
                    <div className="text-[9px] opacity-80 mt-0.5">
                      ลบคำพูด บรรยาย และเอฟเฟกต์เสียงทั้งหมด
                    </div>
                  </button>
                  <button
                    id="btn-clean-scope-keep-sfx"
                    onClick={() => onUpdateSettings({ cleaningScope: 'keep_sfx' })}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      settings.cleaningScope === 'keep_sfx'
                        ? 'bg-violet-500/20 border-violet-500/60 text-violet-100'
                        : 'bg-[#0F1117] border-[#2A3042] text-[#8390AA] hover:text-white'
                    }`}
                  >
                    <div className="text-[10.5px] font-semibold">คง SFX ไว้</div>
                    <div className="text-[9px] opacity-80 mt-0.5">
                      ลบเฉพาะบทพูด เก็บเอฟเฟกต์ต้นฉบับ 100%
                    </div>
                  </button>
                </div>

                <details
                  id="cleaning-prompt-preview"
                  className="mt-2 rounded-lg bg-[#0F1117] border border-[#2A3042] overflow-hidden"
                >
                  <summary className="px-2.5 py-1.5 text-[10px] font-medium text-[#94A0B8] hover:text-white cursor-pointer select-none">
                    ดู Prompt คลีนภาพที่ใช้งานอยู่ (Nano Banana)
                  </summary>
                  <pre className="px-2.5 pb-2.5 pt-1 text-[9.5px] leading-relaxed text-[#C6CFE2] whitespace-pre-wrap break-words font-mono max-h-48 overflow-y-auto border-t border-[#202636]">
                    {getCleaningPrompt(settings.cleaningScope)}
                  </pre>
                </details>
              </div>

              {/* Slice Height */}
              <div>
                <div className="flex items-center justify-between text-[10px] text-[#94A0B8] mb-1">
                  <span>ความสูงตัดภาพมังฮวา</span>
                  <span className="text-white font-semibold tabular-nums">
                    {settings.sliceHeight}px
                  </span>
                </div>
                <input
                  type="range"
                  min={900}
                  max={2400}
                  step={100}
                  value={settings.sliceHeight}
                  onChange={(e) => onUpdateSettings({ sliceHeight: Number(e.target.value) })}
                  className="w-full studio-slider"
                />
              </div>
            </div>

            {/* Glossary Table */}
            <div className="rounded-xl bg-[#1D212E] border border-[#2A3042] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-semibold text-white inline-flex items-center gap-1.5">
                  <BookMarked className="w-3.5 h-3.5 text-violet-400" />
                  คลังคำศัพท์บังคับ ({glossary.length})
                </div>
              </div>
              <p className="text-[9.5px] text-[#7D8AA5]">
                ชื่อตัวละคร สรรพนาม และศัพท์เฉพาะที่ AI จะต้องแปลตรงกันทุกหน้าทั้งตอน
              </p>

              {/* Add new entry form */}
              <form onSubmit={handleAddGlossary} className="space-y-1.5 bg-[#141720] p-2 rounded-lg border border-[#2A3042]">
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    id="glossary-input-source"
                    type="text"
                    value={newSrc}
                    onChange={(e) => setNewSrc(e.target.value)}
                    placeholder="ต้นฉบับ (เช่น 俺)"
                    className="h-7 rounded bg-[#0F1117] border border-[#323A52] px-2 text-[10.5px] text-white focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    id="glossary-input-target"
                    type="text"
                    value={newTgt}
                    onChange={(e) => setNewTgt(e.target.value)}
                    placeholder="คำแปล (เช่น ข้า)"
                    className="h-7 rounded bg-[#0F1117] border border-[#323A52] px-2 text-[10.5px] text-white focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="หมายเหตุ (ไม่บังคับ)"
                    className="flex-1 h-7 rounded bg-[#0F1117] border border-[#323A52] px-2 text-[10px] text-white focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    id="btn-add-glossary"
                    type="submit"
                    className="h-7 px-2.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    เพิ่ม
                  </button>
                </div>
              </form>

              {/* Existing rows */}
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {glossary.map((entry) => (
                  <div
                    key={entry.id}
                    className="grid grid-cols-[1fr_1fr_auto] gap-1 items-center bg-[#141720] border border-[#2A3042] rounded-lg p-1.5"
                  >
                    <input
                      value={entry.source}
                      onChange={(e) =>
                        onUpdateGlossaryEntry(entry.id, { source: e.target.value })
                      }
                      className="min-w-0 bg-transparent text-[10.5px] text-[#C6CFE2] px-1 focus:outline-none focus:bg-[#0F1117] rounded"
                    />
                    <input
                      value={entry.target}
                      onChange={(e) =>
                        onUpdateGlossaryEntry(entry.id, { target: e.target.value })
                      }
                      className="min-w-0 bg-transparent text-[10.5px] text-indigo-300 font-medium px-1 focus:outline-none focus:bg-[#0F1117] rounded"
                    />
                    <button
                      onClick={() => onDeleteGlossaryEntry(entry.id)}
                      className="p-1 text-[#6E7A94] hover:text-rose-400 cursor-pointer"
                      title="ลบคำนี้"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
