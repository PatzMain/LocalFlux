import React from "react";
import { ShieldCheck } from "lucide-react";
import { CURRENT_APP_VERSION } from "../../features/updater";

interface HeaderProps {
  activeTab: string;
}

export const Header: React.FC<HeaderProps> = ({ activeTab }) => {
  const titles: Record<string, string> = {
    converter: "Converter",
    downloads: "Active Downloads",
    history: "History",
    settings: "Settings",
  };

  return (
    <header className="sticky top-0 z-30 bg-slate-950/80 backdrop-blur-md border-b border-slate-800/80 px-4 py-3 flex items-center justify-between safe-top">
      <div className="flex items-center space-x-2.5">
        <img
          src="/app-icon.png"
          alt="LocalFlux Logo"
          className="w-8 h-8 object-contain drop-shadow-[0_2px_8px_rgba(56,189,248,0.25)] select-none"
        />
        <div>
          <h1 className="text-base font-bold tracking-tight text-white flex items-center gap-1.5">
            LocalFlux
            <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
              v{CURRENT_APP_VERSION}
            </span>
          </h1>
          <p className="text-[11px] text-slate-400 font-medium">
            {titles[activeTab] || "Media Downloader"}
          </p>
        </div>
      </div>

      <div className="flex items-center space-x-1 text-xs text-emerald-400 font-medium bg-emerald-950/50 border border-emerald-800/50 px-2 py-1 rounded-full">
        <ShieldCheck className="w-3.5 h-3.5" />
        <span>Private</span>
      </div>
    </header>
  );
};
