import React from "react";

interface BadgeProps {
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "success" | "warning" | "danger" | "neutral";
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = "neutral",
  className = "",
}) => {
  const variantStyles = {
    primary: "bg-blue-900/60 text-blue-300 border-blue-700/50",
    secondary: "bg-purple-900/60 text-purple-300 border-purple-700/50",
    success: "bg-emerald-900/60 text-emerald-300 border-emerald-700/50",
    warning: "bg-amber-900/60 text-amber-300 border-amber-700/50",
    danger: "bg-rose-900/60 text-rose-300 border-rose-700/50",
    neutral: "bg-slate-800 text-slate-300 border-slate-700",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};
