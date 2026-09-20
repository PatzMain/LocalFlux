import React from "react";
import { Loader2 } from "lucide-react";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "outline";
  size?: "sm" | "md" | "lg" | "icon";
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = "primary",
      size = "md",
      loading = false,
      disabled,
      className = "",
      ...props
    },
    ref
  ) => {
    const base =
      "inline-flex items-center justify-center font-medium transition-all duration-150 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/50 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950";

    const variants = {
      primary:
        "bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-semibold shadow-lg shadow-sky-500/20 border border-sky-400/30",
      secondary:
        "bg-slate-900/90 hover:bg-slate-800 active:bg-slate-950 text-slate-200 border border-white/10 shadow-sm backdrop-blur-md",
      outline:
        "bg-transparent hover:bg-white/[0.04] text-slate-300 hover:text-white border border-white/15 active:bg-white/[0.08]",
      ghost:
        "bg-transparent hover:bg-white/[0.06] text-slate-400 hover:text-slate-100 active:bg-white/[0.10]",
      danger:
        "bg-rose-500/15 hover:bg-rose-500/25 active:bg-rose-500/30 text-rose-300 border border-rose-500/30 shadow-sm",
    };

    const sizes = {
      sm: "text-xs px-3 py-1.5 min-h-[38px] rounded-lg gap-1.5",
      md: "text-sm px-4 py-2.5 min-h-[44px] rounded-xl gap-2",
      lg: "text-base px-6 py-3.5 min-h-[48px] rounded-xl gap-2.5",
      icon: "p-2.5 min-h-[44px] min-w-[44px] rounded-xl items-center justify-center",
    };

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
        {...props}
      >
        {loading && <Loader2 className="w-4 h-4 animate-spin shrink-0 mr-1.5" />}
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";
