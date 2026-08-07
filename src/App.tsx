import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { AmbientBackground } from "./components/AmbientBackground";
import { Sidebar } from "./components/Sidebar";
import { Titlebar } from "./components/Titlebar";
import type { View } from "./lib/types";
import { AppDetailModal } from "./views/AppDetailModal";
import { Month } from "./views/Month";
import { Settings } from "./views/Settings";
import { Today } from "./views/Today";
import { Week } from "./views/Week";

const TITLES: Record<View, string> = {
  today: "Today",
  week: "This week",
  month: "This month",
  settings: "Settings",
};

export default function App() {
  const [view, setView] = useState<View>("today");
  const [detailApp, setDetailApp] = useState<number | null>(null);
  const [animPaused, setAnimPaused] = useState(false);

  // The ambient background runs 24/7 otherwise — freeze it whenever the
  // window is unfocused or hidden to the tray, resume on focus.
  useEffect(() => {
    const pause = () => setAnimPaused(true);
    const resume = () => setAnimPaused(false);
    const vis = () => (document.hidden ? pause() : resume());
    window.addEventListener("blur", pause);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", vis);
    return () => {
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  return (
    <div className="relative flex h-full flex-col">
      <AmbientBackground paused={animPaused} />
      <Titlebar />
      <div className="relative z-10 flex min-h-0 flex-1">
        <Sidebar view={view} onNavigate={setView} animPaused={animPaused} />
        <main className="min-w-0 flex-1 overflow-y-auto px-6 pt-1">
          <AnimatePresence mode="wait">
            <motion.div
              key={view}
              initial={{ opacity: 0, x: 26 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -26 }}
              transition={{ type: "spring", stiffness: 300, damping: 32, mass: 0.9 }}
            >
              <h1 className="mb-4 mt-2 text-[22px] font-extrabold tracking-tight">
                {TITLES[view]}
              </h1>
              {view === "today" && <Today onOpenApp={setDetailApp} />}
              {view === "week" && <Week />}
              {view === "month" && <Month />}
              {view === "settings" && <Settings />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <AppDetailModal appId={detailApp} onClose={() => setDetailApp(null)} />
    </div>
  );
}
