import { useState, lazy, Suspense } from "react";
import { I18nProvider } from "./i18n/I18nContext";
import { SocketProvider, useUI } from "./context/SocketContext";
import Header from "./components/Header";
import LiveTab from "./components/live/LiveTab";
import Sidebar from "./components/Sidebar";
import ToastContainer from "./components/Toast";
import StartupCheck from "./components/StartupCheck";
import { version as appVersion } from "../../package.json";

const SettingsModal = lazy(() => import("./components/settings/SettingsTab"));
const OverlayWindow = lazy(() => import("./components/live/OverlayWindow"));

function AppContent() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { overlayVisible } = useUI();

  return (
    <>
      <div className="lt-app-frame">
        {sidebarOpen && <Sidebar onClose={() => setSidebarOpen(false)} />}
        <div className="lt-main-shell">
          <Header
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleSidebar={() => setSidebarOpen((open) => !open)}
            sidebarOpen={sidebarOpen}
          />
          <div className="flex-1 overflow-hidden flex flex-col">
            <LiveTab />
          </div>
          <footer className="lt-footer">
            <span>Live Translator v{appVersion}</span>
          </footer>
        </div>
      </div>
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal onClose={() => setSettingsOpen(false)} />
        </Suspense>
      )}
      {overlayVisible && !window.electronAPI?.isElectron && (
        <Suspense fallback={null}>
          <OverlayWindow />
        </Suspense>
      )}
      <ToastContainer />
      <StartupCheck />
    </>
  );
}

export default function App() {
  return (
    <I18nProvider>
    <SocketProvider>
      <AppContent />
    </SocketProvider>
    </I18nProvider>
  );
}
