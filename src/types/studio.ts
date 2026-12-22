export type BlockCategory = 'dialogue' | 'thought' | 'shout' | 'narration' | 'sfx';

export type ReadingDirection = 'rtl' | 'ltr';

export type CleaningMode = 'ai' | 'local';

export type CleaningScope = 'all' | 'keep_sfx';

export type HealingBrushMode = 'diffusion' | 'patch';

export type SourceLanguage = 'auto' | 'ja' | 'ko' | 'zh' | 'en';

export type TonePreset =
  | 'general'
  | 'fantasy'
  | 'wuxia'
  | 'romance'
  | 'comedy';

export type ThaiFontFamily =
  | 'Prompt'
  | 'Kanit'
  | 'Sarabun'
  | 'Mali'
  | 'Itim'
  | 'Sriracha'
  | 'Noto Sans Thai'
  | 'Charmonman';

export type TextAlignMode = 'left' | 'center' | 'right';

export type CompareMode = 'normal' | 'split';

export type PageStatus = 'idle' | 'processing' | 'detected' | 'cleaned' | 'translated' | 'error';

export type RightTab = 'script' | 'style' | 'settings';

export type ImageModelId =
  | 'gemini-nano-banana-3'
  | 'gemini-nano-banana-2.1'
  | 'gemini-3.1-flash-image'
  | 'gemini-3.1-flash-lite-image'
  | 'gemini-2.5-flash-image'
  | 'gemini-3-pro-image';

export type TextModelId =
  | 'gemini-2.5-flash'
  | 'gemini-2.5-flash-lite'
  | 'gemini-3.8-flash'
  | 'gemini-3.5-flash'
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.1-flash-lite'
  | 'gemini-helium'
  | 'gemini-2.0-flash'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export interface BlockStyle {
  fontFamily: ThaiFontFamily;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700 | 800;
  italic: boolean;
  lineHeight: number;
  align: TextAlignMode;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  rotation: number; // degrees
  bgPatchEnabled: boolean;
  bgPatchColor: string;
  bgPatchOpacity: number; // 0..1
  bgPatchRadius: number;
  bgPatchPadding: number;
}

export interface DetectedRawBlock {
  id: string;
  /** [ymin, xmin, ymax, xmax] normalized 0..1000 */
  box_2d: [number, number, number, number];
  originalText: string;
  category: BlockCategory;
  textColor: string;
  bgColor: string;
  isVertical: boolean;
  /** true if inside a speech/narration box, false if floating directly over artwork/screentone */
  hasBubble?: boolean;
  /** true if floating text has a contrasting white/black outer stroke/halo */
  hasOutline?: boolean;
}

export interface TextBlock extends DetectedRawBlock {
  translatedText: string;
  /** Pixel coordinates relative to original full-res page */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Editable typography & patch styling */
  style: BlockStyle;
  /** Keep optional user-lock when resizing */
  autoFitLocked?: boolean;
  /** Per-block halo expansion radius (0-6px) for floating text local inpainting */
  haloExpand?: number;
}

export interface MangaPage {
  id: string;
  name: string;
  sourceFileName: string;
  sliceIndex?: number;
  sliceTotal?: number;
  width: number;
  height: number;
  /** Full-resolution image data URL / object URL for rendering & export */
  originalUrl: string;
  /** Optional downscaled JPEG data URL (longest edge <= 1600px) for API calls */
  apiImageDataUrl?: string;
  /** Cleaned image URL (from AI Redraw or Fast Local Clean) */
  cleanedUrl?: string;
  cleanedMode?: CleaningMode;
  blocks: TextBlock[];
  /** Optional demo preset data so users can test full flow without an API key */
  demoBlocks?: TextBlock[];
  demoCleanedUrl?: string;
  demoCleanedKeepSfxUrl?: string;
  status: PageStatus;
  hasDetected: boolean;
  hasCleaned: boolean;
  hasTranslated: boolean;
  errorMessage?: string;
  failedStep?: 'detect' | 'clean' | 'translate';
  isTallOriginal?: boolean;
}

export interface GlossaryEntry {
  id: string;
  source: string;
  target: string;
  note?: string;
}

export interface StudioSettings {
  apiKey: string;
  extraApiKeys: string;
  autoWaitQuota: boolean;
  singlePassAutoAll: boolean;
  textModel: TextModelId;
  imageModel: ImageModelId;
  readingDirection: ReadingDirection;
  cleaningMode: CleaningMode;
  cleaningScope: CleaningScope;
  sourceLanguage: SourceLanguage;
  tonePreset: TonePreset;
  autoSliceEnabled: boolean;
  sliceHeight: number;
  demoModeWhenNoKey: boolean;
}

export interface LayerVisibility {
  original: boolean;
  cleaned: boolean;
  text: boolean;
  guides: boolean;
}

export interface PipelineProgress {
  active: boolean;
  stepLabel: string;
  current: number;
  total: number;
  detail?: string;
  cooldownSeconds?: number;
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
  retryAction?: {
    label: string;
    pageId?: string;
    step?: 'detect' | 'clean' | 'translate';
  };
}

export const THAI_FONTS: {
  id: ThaiFontFamily;
  label: string;
  desc: string;
  sample: string;
}[] = [
  { id: 'Prompt', label: 'Prompt', desc: 'มังงะ/มังฮวาสมัยใหม่ อ่านง่ายคมชัด', sample: 'นี่มัน… ดาบในตำนาน!' },
  { id: 'Kanit', label: 'Kanit', desc: 'หนักแน่น เหมาะกับคำตะโกน/แอ็กชัน', sample: 'หยุดเดี๋ยวนี้นะ!' },
  { id: 'Sarabun', label: 'Sarabun', desc: 'บทบรรยายสุภาพ สะอาดตา', sample: 'ณ ดินแดนอันไกลโพ้น' },
  { id: 'Mali', label: 'Mali', desc: 'ลายมือน่ารัก เหมาะกับคอมเมดี้/ความคิด', sample: 'เอ๊ะ... จริงเหรอเนี่ย?' },
  { id: 'Itim', label: 'Itim', desc: 'โค้งมน เป็นกันเอง สไตล์เว็บตูน', sample: 'วันนี้สนุกมากเลย!' },
  { id: 'Sriracha', label: 'Sriracha', desc: 'พู่กันจัดจ้าน เหมาะกับ SFX/เอฟเฟกต์', sample: 'ครืนนน!! วูบบ!' },
  { id: 'Noto Sans Thai', label: 'Noto Sans Thai', desc: 'มาตรฐานบาลานซ์สูง อ่านสบาย', sample: 'เราต้องรอดไปให้ได้' },
  { id: 'Charmonman', label: 'Charmonman', desc: 'อ่อนช้อย โบราณ เหมาะกับกำลังภายใน', sample: 'ข้าขอสาบานด้วยชีวิต' },
];

export const TONE_PRESETS: {
  id: TonePreset;
  label: string;
  subtitle: string;
  instruction: string;
}[] = [
  {
    id: 'general',
    label: 'มังงะทั่วไป (ธรรมชาติ)',
    subtitle: 'ลื่นไหล สมจริงเหมือนนักแปลมืออาชีพ',
    instruction:
      'Use natural, conversational Thai comic dialogue that feels authentic to modern manga scanlations/official Thai releases. Keep sentences concise so they fit neatly in speech bubbles.',
  },
  {
    id: 'fantasy',
    label: 'แฟนตาซี/ต่างโลก',
    subtitle: 'ศัพท์เวทมนตร์ กิลด์ สเตตัส สุดอลังการ',
    instruction:
      'Use fantasy/isekai Thai register suitable for magic, dungeons, guilds, ranks, and RPG-style narration. Keep names epic, spells dramatic, and preserve polite/casual hierarchy between nobles, knights, and adventurers.',
  },
  {
    id: 'wuxia',
    label: 'จีนกำลังภายใน (ภาษาโบราณ)',
    subtitle: 'ข้า/เจ้า ท่านจอมยุทธ์ วรยุทธ์และสำนวนจีน',
    instruction:
      'Use classical Thai wuxia/murim diction: pronouns like ข้า/เจ้า/ท่าน/ศิษย์พี่/ผู้อาวุโส, martial arts terms like วรยุทธ์, ลมปราณ, กระบวนท่า, สำนัก, and poetic dignified cadence where appropriate.',
  },
  {
    id: 'romance',
    label: 'โรแมนติก/ดราม่า',
    subtitle: 'ละมุน อ่อนโยน เก็บรายละเอียดอารมณ์',
    instruction:
      'Use emotionally resonant, tender, and nuanced Thai prose suitable for romance and drama webtoons/manga. Convey hesitation, warmth, heartbreak, and inner monologues gracefully.',
  },
  {
    id: 'comedy',
    label: 'คอมเมดี้ (ภาษาปาก/วัยรุ่น)',
    subtitle: 'ฮา จังหวะโบ๊ะบ๊ะ ภาษาพูดสนุกสนาน',
    instruction:
      'Use punchy, playful, energetic colloquial Thai slang and comedic timing appropriate for teen/slice-of-life humor, exaggeration, and witty retorts without becoming unreadable.',
  },
];

export const SOURCE_LANGUAGES: { id: SourceLanguage; label: string }[] = [
  { id: 'auto', label: 'ตรวจจับอัตโนมัติ (Auto)' },
  { id: 'ja', label: 'ภาษาญี่ปุ่น (日本語)' },
  { id: 'ko', label: 'ภาษาเกาหลี (한국어)' },
  { id: 'zh', label: 'ภาษาจีน (中文)' },
  { id: 'en', label: 'ภาษาอังกฤษ (English)' },
];

export const TEXT_MODEL_OPTIONS: { id: TextModelId; label: string; desc: string }[] = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (แนะนำ • โควต้าฟรีสูง)', desc: 'เสถียร แม่นยำ โควต้าสูงสำหรับ OCR & แปลบริบท' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite (โควต้าสูงสุด • เร็วพิเศษ)', desc: 'ประหยัดและเร็วที่สุด เหมาะกับรันทั้งตอนไม่สะดุด' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', desc: 'รุ่นใหม่ เร็วและประหยัดโทเคน' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', desc: 'สมดุลความแม่นยำและโควต้า' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', desc: 'รุ่นเบา โควต้าแยกต่างหาก' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite', desc: 'สำรองความเร็วสูง' },
  { id: 'gemini-helium', label: 'Gemini Helium', desc: 'เร็ว แม่นยำสูง (สลับหนีอัตโนมัติหาก 503)' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', desc: 'โมเดลสำรองความเสถียรสูง' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', desc: 'เน้นความละเอียดทางภาษาขั้นสูง' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', desc: 'Reasoning ลึกสุดสำหรับบทซับซ้อน' },
];

export const IMAGE_MODEL_OPTIONS: { id: ImageModelId; label: string; desc: string }[] = [
  { id: 'gemini-nano-banana-3', label: 'Nano Banana 3 (แนะนำ)', desc: 'รุ่นล่าสุด คมชัด ลบตัวอักษรเนียนสุด' },
  { id: 'gemini-nano-banana-2.1', label: 'Nano Banana 2.1', desc: 'สมดุลความเร็วและคุณภาพระดับสตูดิโอ' },
  { id: 'gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image', desc: 'ประมวลผลไว เหมาะกับงานจำนวนมาก' },
  { id: 'gemini-3.1-flash-lite-image', label: 'Gemini 3.1 Flash-Lite Image', desc: 'รุ่นเบา โควต้าสำรอง' },
  { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image', desc: 'รุ่นเสถียร สำรองเมื่อรุ่นใหม่เต็ม' },
  { id: 'gemini-3-pro-image', label: 'Gemini 3 Pro Image', desc: 'Reasoning ภาพละเอียดสำหรับฉากซับซ้อน' },
];

export const CATEGORY_META: Record<
  BlockCategory,
  { label: string; badgeClass: string; borderColor: string }
> = {
  dialogue: {
    label: 'บทพูด',
    badgeClass: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/35',
    borderColor: '#6366f1',
  },
  thought: {
    label: 'ความคิด',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/35',
    borderColor: '#38bdf8',
  },
  shout: {
    label: 'ตะโกน',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/35',
    borderColor: '#fb7185',
  },
  narration: {
    label: 'บรรยาย',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
    borderColor: '#fbbf24',
  },
  sfx: {
    label: 'เสียงเอฟเฟกต์',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
    borderColor: '#34d399',
  },
};

export const DEFAULT_GLOSSARY: GlossaryEntry[] = [
  { id: 'g1', source: '聖剣 / 성검', target: 'ดาบศักดิ์สิทธิ์', note: 'อาวุธระดับตำนาน' },
  { id: 'g2', source: '魔王 / 마왕', target: 'จอมมาร', note: 'ชื่อตำแหน่ง' },
  { id: 'g3', source: '俺 / 나', target: 'ฉัน', note: 'สรรพนามตัวเอก' },
  { id: 'g4', source: 'お前 / 너', target: 'นาย', note: 'เรียกเพื่อนสนิท' },
  { id: 'g5', source: '카이', target: 'ไค', note: 'ชื่อตัวเอกมังฮวา' },
];

export const DEFAULT_SETTINGS: StudioSettings = {
  apiKey: '',
  extraApiKeys: '',
  autoWaitQuota: true,
  singlePassAutoAll: true,
  textModel: 'gemini-2.5-flash',
  imageModel: 'gemini-nano-banana-3',
  readingDirection: 'rtl',
  cleaningMode: 'local',
  cleaningScope: 'all',
  sourceLanguage: 'auto',
  tonePreset: 'general',
  autoSliceEnabled: true,
  sliceHeight: 1400,
  demoModeWhenNoKey: true,
};
