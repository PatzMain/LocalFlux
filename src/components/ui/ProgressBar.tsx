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
      className={`w-full bg-surface-inset rounded-full h-1.5 overflow-hidden border border-white/[0.06] ${className}`}
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      {indeterminate ? (
        <div className="bg-sky-400 h-full w-2/5 rounded-full animate-indeterminate" />
      ) : (
        <div
          className="bg-sky-400 h-full rounded-full transition-all duration-200 ease-out"
          style={{ width: `${clamped}%` }}
        />
      )}
    </div>
  );
};
