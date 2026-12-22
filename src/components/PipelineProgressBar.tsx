import React from 'react';
import { Clock, Loader2, Square } from 'lucide-react';
import type { PipelineProgress } from '../types/studio';

interface PipelineProgressBarProps {
  progress: PipelineProgress;
  onCancel?: () => void;
}

export const PipelineProgressBar: React.FC<PipelineProgressBarProps> = ({
  progress,
  onCancel,
}) => {
  if (!progress.active) return null;

  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;
  const isWaiting = Boolean(progress.cooldownSeconds && progress.cooldownSeconds > 0);

  return (
    <div
      className={`bg-[#141720] border-b px-2.5 sm:px-4 py-1 sm:py-1.5 flex items-center gap-2 sm:gap-3 shrink-0 z-20 ${
        isWaiting ? 'border-amber-500/45' : 'border-indigo-500/35'
      }`}
    >
      {isWaiting ? (
        <Clock className="w-3.5 h-3.5 text-amber-400 animate-pulse shrink-0" />
      ) : (
        <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin shrink-0" />
      )}
      <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:gap-3">
        <span className="text-[10px] sm:text-[11px] font-medium text-indigo-100 truncate">
          {progress.stepLabel}
        </span>
        {progress.detail && (
          <span
            className={`text-[9.5px] sm:text-[10.5px] truncate ${
              isWaiting ? 'text-amber-300 font-medium' : 'text-[#8E9BB5] hidden sm:inline'
            }`}
          >
            {progress.detail}
          </span>
        )}
      </div>
      {isWaiting && (
        <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[9.5px] font-semibold tabular-nums shrink-0">
          ⏳ {progress.cooldownSeconds}วิ
        </span>
      )}
      <div className="w-16 sm:w-44 h-1.5 rounded-full bg-[#242A3B] overflow-hidden shrink-0 hidden xs:block sm:block">
        <div
          className={`h-full transition-all duration-300 ${
            isWaiting
              ? 'bg-gradient-to-r from-amber-500 to-orange-500'
              : 'bg-gradient-to-r from-indigo-500 to-violet-500'
          }`}
          style={{ width: `${Math.max(8, pct)}%` }}
        />
      </div>
      <span className="text-[9.5px] sm:text-[10px] font-semibold text-indigo-300 tabular-nums shrink-0 w-9 sm:w-10 text-right">
        {progress.current}/{progress.total}
      </span>
      {onCancel && (
        <button
          id="btn-cancel-pipeline"
          onClick={onCancel}
          className="h-6 px-2 rounded-md bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-[10px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
          title="หยุดการทำงานชั่วคราว (หน้าที่เสร็จแล้วจะถูกเก็บไว้)"
        >
          <Square className="w-2.5 h-2.5 fill-current" />
          <span>หยุด</span>
        </button>
      )}
    </div>
  );
};
