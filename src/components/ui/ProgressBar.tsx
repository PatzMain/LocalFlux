import React from "react";

interface ProgressBarProps {
  progress: number;
  className?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({ progress, className = "" }) => {
  const clamped = Math.min(100, Math.max(0, progress));

  return (
    <div className={`w-full bg-slate-800 rounded-full h-2 overflow-hidden border border-slate-700/50 ${className}`}>
      <div
        className="bg-gradient-to-r from-blue-600 to-cyan-500 h-full rounded-full transition-all duration-300 ease-out shadow-[0_0_12px_rgba(59,130,246,0.5)]"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
};
