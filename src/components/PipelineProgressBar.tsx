import React from 'react';
import { Loader2 } from 'lucide-react';
import type { PipelineProgress } from '../types/studio';

interface PipelineProgressBarProps {
  progress: PipelineProgress;
}

export const PipelineProgressBar: React.FC<PipelineProgressBarProps> = ({ progress }) => {
  if (!progress.active) return null;

  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;

  return (
    <div className="bg-[#141720] border-b border-indigo-500/35 px-2.5 sm:px-4 py-1 sm:py-1.5 flex items-center gap-2 sm:gap-3 shrink-0 z-20">
      <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin shrink-0" />
      <div className="flex-1 min-w-0 flex items-center gap-2 sm:gap-3">
        <span className="text-[10px] sm:text-[11px] font-medium text-indigo-100 truncate">
          {progress.stepLabel}
        </span>
        {progress.detail && (
          <span className="text-[10.5px] text-[#8E9BB5] truncate hidden sm:inline">
            {progress.detail}
          </span>
        )}
      </div>
      <div className="w-20 sm:w-52 h-1.5 rounded-full bg-[#242A3B] overflow-hidden shrink-0">
        <div
          className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
          style={{ width: `${Math.max(8, pct)}%` }}
        />
      </div>
      <span className="text-[9.5px] sm:text-[10px] font-semibold text-indigo-300 tabular-nums shrink-0 w-9 sm:w-10 text-right">
        {progress.current}/{progress.total}
      </span>
    </div>
  );
};
