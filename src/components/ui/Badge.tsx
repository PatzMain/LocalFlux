import React from "react";

export interface BadgeProps {
  children: React.ReactNode;
  variant?:
    | "primary"
    | "secondary"
    | "success"
    | "warning"
    | "danger"
    | "neutral"
    | "cyan";
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = "neutral",
  className = "",
}) => {
  const variantStyles = {
    primary: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    secondary: "bg-slate-500/15 text-slate-200 border-white/15",
    cyan: "bg-sky-500/12 text-sky-300 border-sky-400/25",
    success: "bg-emerald-500/12 text-emerald-300 border-emerald-500/25",
    warning: "bg-amber-500/12 text-amber-300 border-amber-500/25",
    danger: "bg-rose-500/12 text-rose-300 border-rose-500/25",
    neutral: "bg-white/[0.06] text-slate-300 border-white/10",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border tabular-nums select-none ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};
