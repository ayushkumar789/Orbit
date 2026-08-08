import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { AmbientBackground } from "./components/AmbientBackground";
import { Sidebar } from "./components/Sidebar";
import { Titlebar } from "./components/Titlebar";
import { todayISO } from "./lib/format";
import type { View } from "./lib/types";
import { AppDetailModal } from "./views/AppDetailModal";
import { DayDetail } from "./views/DayDetail";
import { Insights } from "./views/Insights";
import { Month } from "./views/Month";
import { Settings } from "./views/Settings";
import { Timeline } from "./views/Timeline";
import { Today } from "./views/Today";
import { Week } from "./views/Week";

/** Views that step through dates render their own header, so they get no title here. */
const SELF_TITLED: View[] = ["day", "month"];

const TITLES: Record<Exclude<View, "day" | "month">, string> = {
  today: "Today",
  week: "This week",
  insights: "Insights",
  timeline: "Timeline",
  settings: "Settings",
};

export default function App() {
  const [view, setView] = useState<View>("today");
  const [detailApp, setDetailApp] = useState<number | null>(null);
  const [dayDate, setDayDate] = useState<string>(() => todayISO());
  const [animPaused, setAnimPaused] = useState(false);

  const openDay = (date: string) => {
    setDayDate(date);
    setView("day");
  };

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
              {!SELF_TITLED.includes(view) && (
                <h1 className="mb-4 mt-2 text-[22px] font-extrabold tracking-tight">
                  {TITLES[view as keyof typeof TITLES]}
                </h1>
              )}
              {view === "today" && <Today onOpenApp={setDetailApp} onOpenDay={openDay} />}
              {view === "day" && (
                <DayDetail date={dayDate} onChangeDate={setDayDate} onOpenApp={setDetailApp} />
              )}
              {view === "week" && <Week />}
              {view === "month" && <Month onOpenDay={openDay} />}
              {view === "insights" && <Insights onOpenDay={openDay} />}
              {view === "timeline" && (
                <Timeline onOpenDay={openDay} onOpenApp={setDetailApp} />
              )}
              {view === "settings" && <Settings />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      <AppDetailModal appId={detailApp} onClose={() => setDetailApp(null)} />
    </div>
  );
}
