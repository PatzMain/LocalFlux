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
    { id: "converter", label: "Convert", icon: Zap, badge: null as number | null },
    {
      id: "downloads",
      label: "Queue",
      icon: ArrowDownToLine,
      badge: activeDownloadsCount > 0 ? activeDownloadsCount : null,
    },
    { id: "history", label: "History", icon: History, badge: null as number | null },
    { id: "settings", label: "Settings", icon: Settings, badge: null as number | null },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-canvas/95 backdrop-blur-lg border-t border-white/[0.08] px-2 pt-1.5 pb-2 safe-bottom"
    >
      <div className="grid grid-cols-4 gap-1 max-w-md mx-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              type="button"
              aria-current={isActive ? "page" : undefined}
              className={`relative flex flex-col items-center justify-center min-h-[50px] py-1.5 px-1 rounded-xl transition-all duration-150 select-none active:scale-[0.96] ${
                isActive
                  ? "bg-sky-500/12 text-sky-400"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <div className="relative flex items-center justify-center">
                <Icon
                  className={`size-5 transition-transform duration-150 ${
                    isActive ? "text-sky-400" : "text-slate-400"
                  }`}
                />
                {tab.badge !== null && (
                  <span className="absolute -top-1.5 -right-3 bg-sky-500 text-slate-950 text-[10px] font-mono font-bold px-1.5 rounded-full min-w-[17px] leading-[17px] text-center tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </div>
              <span
                className={`text-[11px] mt-1 tracking-tight ${
                  isActive ? "font-semibold text-sky-300" : "font-medium"
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
