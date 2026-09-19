import { useState, useEffect } from "react";
import { Header } from "./components/layout/Header";
import { Navigation } from "./components/layout/Navigation";
import { ConverterView } from "./features/converter/ConverterView";
import { DownloadsView } from "./features/downloads/DownloadsView";
import { HistoryView } from "./features/history/HistoryView";
import { SettingsView } from "./features/settings/SettingsView";
import { useDownloadStore } from "./stores/downloadStore";

export function App() {
  const [activeTab, setActiveTab] = useState<string>("converter");
  const { init, activeJobs } = useDownloadStore();

  useEffect(() => {
    init();
  }, [init]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      <Header activeTab={activeTab} />

      <main className="flex-1 w-full max-w-md mx-auto">
        {activeTab === "converter" && (
          <ConverterView onDownloadStarted={() => setActiveTab("downloads")} />
        )}
        {activeTab === "downloads" && <DownloadsView />}
        {activeTab === "history" && <HistoryView />}
        {activeTab === "settings" && <SettingsView />}
      </main>

      <Navigation
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        activeDownloadsCount={activeJobs.length}
      />
    </div>
  );
}

export default App;
