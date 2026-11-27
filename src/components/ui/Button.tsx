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
      type = "button",
      ...props
    },
    ref
  ) => {
    const base =
      "inline-flex items-center justify-center font-semibold transition-all duration-150 active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

    const variants = {
      primary:
        "bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 border border-sky-300/30 shadow-sm",
      secondary:
        "bg-surface-elevated hover:bg-[#1c2433] active:bg-surface text-slate-100 border border-white/10 shadow-sm",
      outline:
        "bg-transparent hover:bg-white/[0.05] text-slate-200 hover:text-white border border-white/12 active:bg-white/[0.08]",
      ghost:
        "bg-transparent hover:bg-white/[0.06] text-slate-300 hover:text-white active:bg-white/[0.10] border border-transparent",
      danger:
        "bg-rose-500/12 hover:bg-rose-500/20 active:bg-rose-500/25 text-rose-300 border border-rose-500/30",
    };

    const sizes = {
      sm: "text-xs px-3 py-1.5 min-h-[38px] rounded-xl gap-1.5",
      md: "text-sm px-4 py-2.5 min-h-[44px] rounded-xl gap-2",
      lg: "text-sm px-5 py-3 min-h-[48px] rounded-xl gap-2",
      icon: "p-2.5 min-h-[44px] min-w-[44px] rounded-xl items-center justify-center",
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
        {...props}
      >
        {loading && <Loader2 className="size-4 animate-spin shrink-0" />}
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";
