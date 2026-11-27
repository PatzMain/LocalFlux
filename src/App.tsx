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
  const { init, activeJobs, history } = useDownloadStore();
  const checkUpdates = useUpdateStore((s) => s.check);

  useEffect(() => {
    init();
    // Automatic silent background check on startup (respects 24h snooze cooldown)
    checkUpdates(false);
  }, [init, checkUpdates]);

  const finishedCount = history.filter(
    (j) => j.status === "completed" || j.status === "failed" || j.status === "cancelled"
  ).length;

  return (
    <div className="min-h-screen bg-canvas text-slate-100 flex flex-col font-sans selection:bg-sky-500/30">
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeDownloadsCount={activeJobs.length}
        historyCount={finishedCount}
      />

      <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-28 md:pb-12">
        {activeTab === "converter" && (
          <ConverterView onDownloadStarted={() => setActiveTab("downloads")} />
        )}
        {activeTab === "downloads" && (
          <DownloadsView onNavigateConverter={() => setActiveTab("converter")} />
        )}
        {activeTab === "history" && (
          <HistoryView onNavigateConverter={() => setActiveTab("converter")} />
        )}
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
