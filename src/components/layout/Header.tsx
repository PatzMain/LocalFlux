import React from "react";
import {
  ArrowDownToLine,
  ArrowUpCircle,
  History,
  Settings,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { CURRENT_APP_VERSION, useUpdateStore } from "../../features/updater";

export interface HeaderProps {
  activeTab: string;
  setActiveTab?: (tab: string) => void;
  activeDownloadsCount?: number;
  historyCount?: number;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  activeDownloadsCount = 0,
  historyCount = 0,
}) => {
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  const updateInfo = useUpdateStore((s) => s.updateInfo);
  const openUpdateDialog = useUpdateStore((s) => s.openDialog);

  const navItems = [
    { id: "converter", label: "Convert", icon: Zap, badge: null as number | null },
    {
      id: "downloads",
      label: "Queue",
      icon: ArrowDownToLine,
      badge: activeDownloadsCount > 0 ? activeDownloadsCount : null,
    },
    {
      id: "history",
      label: "History",
      icon: History,
      badge: historyCount > 0 ? historyCount : null,
      mutedBadge: true,
    },
    { id: "settings", label: "Settings", icon: Settings, badge: null as number | null },
  ];

  return (
    <header className="sticky top-0 z-30 bg-canvas/90 backdrop-blur-md border-b border-white/[0.08] safe-top">
      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
        {/* Brand Identity */}
        <button
          type="button"
          onClick={() => setActiveTab?.("converter")}
          className="flex items-center gap-2.5 min-w-0 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50 rounded-xl py-1 pr-1"
        >
          <div className="size-8 sm:size-9 shrink-0 rounded-xl bg-surface border border-white/[0.08] flex items-center justify-center p-1 group-hover:border-white/15 transition-colors">
            <img
              src="/app-icon.png"
              alt="LocalFlux"
              className="size-full object-contain select-none"
            />
          </div>
          <div className="min-w-0 flex items-center gap-2">
            <span className="text-base font-bold tracking-tight text-white truncate">
              LocalFlux
            </span>
            <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-white/[0.05] text-slate-400 border border-white/[0.08] tabular-nums shrink-0">
              v{CURRENT_APP_VERSION}
            </span>
          </div>
        </button>

        {/* Desktop / Tablet Segmented Navigation */}
        {setActiveTab && (
          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-1 bg-surface p-1 rounded-xl border border-white/[0.08]"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 min-h-[36px] select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50 ${
                    isActive
                      ? "bg-surface-elevated text-white border border-white/12 shadow-sm"
                      : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.03] border border-transparent"
                  }`}
                >
                  <Icon
                    className={`size-3.5 ${
                      isActive ? "text-sky-400" : "text-slate-400"
                    }`}
                  />
                  <span>{item.label}</span>
                  {item.badge !== null && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono tabular-nums ${
                        item.mutedBadge
                          ? "bg-white/[0.08] text-slate-300"
                          : "bg-sky-500 text-slate-950"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Right Utility Pill */}
        <div className="flex items-center gap-2 shrink-0">
          {hasUpdate && updateInfo ? (
            <button
              type="button"
              onClick={openUpdateDialog}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 bg-sky-500/12 hover:bg-sky-500/20 border border-sky-400/30 px-2.5 py-1.5 rounded-full transition active:scale-95 min-h-[34px]"
            >
              <ArrowUpCircle className="size-3.5 shrink-0" />
              <span className="font-mono text-[11px]">v{updateInfo.version}</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full shrink-0">
              <ShieldCheck className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">On-Device</span>
              <span className="sm:hidden">Local</span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
