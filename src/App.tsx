import { useState, useEffect } from "react";
import { Header } from "./components/layout/Header";
import { Navigation } from "./components/layout/Navigation";
import { ConverterView } from "./features/converter/ConverterView";
import { DownloadsView } from "./features/downloads/DownloadsView";
import { HistoryView } from "./features/history/HistoryView";
import { SettingsView } from "./features/settings/SettingsView";
import { UpdateDialog, useUpdateStore } from "./features/updater";
import { useDownloadStore } from "./stores/downloadStore";

export function App() {
  const [activeTab, setActiveTab] = useState<string>("converter");
  const { init, activeJobs, needsResume } = useDownloadStore();
  const checkUpdates = useUpdateStore((s) => s.check);

  useEffect(() => {
    init();
    // Automatic silent background check on startup (respects 24h snooze cooldown)
    checkUpdates(false);
  }, [init, checkUpdates]);

  useEffect(() => { if (needsResume) setActiveTab("downloads"); }, [needsResume]);

  return (
    <div className="app-shell min-w-0 bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-sky-500/30">
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeDownloadsCount={activeJobs.length}
      />

      <main className="flex-1 min-w-0 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        {activeTab === "converter" && (
          <ConverterView onDownloadStarted={() => setActiveTab("downloads")} />
        )}
        {activeTab === "downloads" && (
          <DownloadsView onNavigateConverter={() => setActiveTab("converter")} />
        )}
        {activeTab === "history" && <HistoryView />}
        {activeTab === "settings" && <SettingsView />}
      </main>

      <Navigation
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeDownloadsCount={activeJobs.length}
      />

      <UpdateDialog />
    </div>
  );
}

export default App;
