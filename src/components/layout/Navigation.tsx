import React from "react";
import { ArrowDownToLine, History, Settings, Zap } from "lucide-react";

export interface NavigationProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  activeDownloadsCount: number;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  setActiveTab,
  activeDownloadsCount,
}) => {
  const tabs = [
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
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-950/90 backdrop-blur-2xl border-t border-white/[0.08] px-3 py-2 safe-bottom shadow-2xl"
    >
      <div className="grid grid-cols-4 items-center max-w-md mx-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              type="button"
              className={`relative flex flex-col items-center justify-center min-w-0 min-h-[46px] px-2 py-1 rounded-2xl transition-all duration-150 select-none active:scale-95 ${
                isActive
                  ? "text-sky-400 font-semibold"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={`size-5 transition-transform duration-200 ${
                    isActive ? "scale-110 text-sky-400" : "text-slate-400"
                  }`}
                />
                {tab.badge != null && (
                  <span className="absolute -top-1.5 -right-2.5 bg-sky-500 text-slate-950 text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full min-w-[17px] text-center shadow-md tabular-nums">
                    {tab.badge > 99 ? "99+" : tab.badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] mt-1 tracking-tight">{tab.label}</span>
              {isActive && (
                <span className="absolute -bottom-1 w-6 h-0.5 bg-sky-400 rounded-full shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
