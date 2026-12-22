import React from 'react';
import { AlertCircle, CheckCircle2, Info, RotateCcw, TriangleAlert, X } from 'lucide-react';
import type { ToastMessage } from '../types/studio';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
  onRetry: (toast: ToastMessage) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismiss,
  onRetry,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-14 lg:bottom-5 left-2.5 right-2.5 sm:left-auto sm:right-5 sm:max-w-sm sm:w-full z-[100] flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const tone =
          toast.type === 'success'
            ? {
                border: 'border-emerald-500/40',
                icon: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />,
                bg: 'bg-[#181B24]/95',
              }
            : toast.type === 'error'
            ? {
                border: 'border-rose-500/45',
                icon: <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />,
                bg: 'bg-[#1D1620]/95',
              }
            : toast.type === 'warning'
            ? {
                border: 'border-amber-500/45',
                icon: <TriangleAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />,
                bg: 'bg-[#1C1A16]/95',
              }
            : {
                border: 'border-indigo-500/40',
                icon: <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />,
                bg: 'bg-[#181B24]/95',
              };

        return (
          <div
            key={toast.id}
            className={`animate-toast-in pointer-events-auto rounded-xl border ${tone.border} ${tone.bg} backdrop-blur-md shadow-2xl px-3 py-2.5 sm:px-3.5 sm:py-3 flex items-start gap-2.5`}
          >
            {tone.icon}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-[#F1F3F9] leading-snug">
                {toast.title}
              </p>
              {toast.message && (
                <p className="text-[11px] text-[#94A0B8] mt-1 leading-relaxed break-words">
                  {toast.message}
                </p>
              )}
              {toast.retryAction && (
                <button
                  onClick={() => onRetry(toast)}
                  className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-200 border border-indigo-500/35 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  {toast.retryAction.label}
                </button>
              )}
            </div>
            <button
              onClick={() => onDismiss(toast.id)}
              className="text-[#6E7A94] hover:text-[#F1F3F9] p-0.5 rounded transition-colors cursor-pointer"
              aria-label="ปิดการแจ้งเตือน"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
