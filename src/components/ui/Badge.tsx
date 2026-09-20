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
    primary: "bg-blue-500/15 text-blue-300 border-blue-500/30",
    secondary: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
    cyan: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    success: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    warning: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    danger: "bg-rose-500/15 text-rose-300 border-rose-500/30",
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
