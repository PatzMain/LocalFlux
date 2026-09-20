import React from "react";

export interface ProgressBarProps {
  progress: number;
  className?: string;
  indeterminate?: boolean;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  progress,
  className = "",
  indeterminate = false,
}) => {
  const clamped = Math.min(100, Math.max(0, progress));

  return (
    <div
      className={`w-full bg-slate-900/90 rounded-full h-2 overflow-hidden border border-white/10 ${className}`}
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {indeterminate ? (
        <div className="bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 h-full w-2/5 rounded-full animate-pulse shadow-[0_0_12px_rgba(56,189,248,0.5)]" />
      ) : (
        <div
          className="bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 h-full rounded-full transition-all duration-200 ease-out shadow-[0_0_12px_rgba(56,189,248,0.4)]"
          style={{ width: `${clamped}%` }}
        />
      )}
    </div>
  );
};
