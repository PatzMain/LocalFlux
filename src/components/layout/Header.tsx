import React from "react";
import { ArrowDownToLine, History, Settings, ShieldCheck, Zap } from "lucide-react";
import { CURRENT_APP_VERSION } from "../../features/updater";

export interface HeaderProps {
  activeTab: string;
  setActiveTab?: (tab: string) => void;
  activeDownloadsCount?: number;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  activeDownloadsCount = 0,
}) => {
  const titles: Record<string, string> = {
    converter: "Converter",
    downloads: "Active Queue",
    history: "Library History",
    settings: "Settings",
  };

  const navItems = [
    { id: "converter", label: "Convert", icon: Zap },
    {
      id: "downloads",
      label: "Queue",
      icon: ArrowDownToLine,
      badge: activeDownloadsCount > 0 ? activeDownloadsCount : null,
    },
    { id: "history", label: "History", icon: History },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  return (
    <header className="sticky top-0 z-30 bg-slate-950/85 backdrop-blur-xl border-b border-white/[0.08] px-4 py-3 safe-top">
      <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
        {/* Brand & Identity */}
        <div className="flex items-center space-x-3 min-w-0">
          <div className="relative size-9 shrink-0 flex items-center justify-center">
            <img
              src="/app-icon.png"
              alt="LocalFlux Logo"
              className="size-9 object-contain drop-shadow-[0_2px_10px_rgba(56,189,248,0.3)] select-none"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white flex items-center gap-1.5 truncate">
                LocalFlux
              </h1>
              <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-400 border border-sky-500/20 tabular-nums shrink-0">
                v{CURRENT_APP_VERSION}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-medium truncate md:hidden">
              {titles[activeTab] || "Media Downloader"}
            </p>
          </div>
        </div>

        {/* Desktop / Tablet Navigation Pills (Hidden on Mobile) */}
        {setActiveTab && (
          <nav aria-label="Main Navigation" className="hidden md:flex shrink-0 items-center gap-1 bg-slate-900/80 p-1 rounded-2xl border border-white/10 shadow-inner">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  type="button"
                  className={`relative flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all duration-150 min-h-[38px] select-none ${
                    isActive
                      ? "bg-sky-500/20 text-sky-200 border border-sky-400/30 shadow-sm"
                      : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent"
                  }`}
                >
                  <Icon className={`size-4 ${isActive ? "text-sky-400" : "text-slate-400"}`} />
                  <span>{item.label}</span>
                  {item.badge != null && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold font-mono bg-sky-500 text-slate-950 tabular-nums">
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Private Local Badge */}
        <div className="flex items-center space-x-1.5 text-xs text-emerald-400 font-medium bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full shrink-0 shadow-sm">
          <ShieldCheck className="size-3.5" />
          <span className="hidden lg:inline">Local &amp; Private</span>
        </div>
      </div>
    </header>
  );
};
