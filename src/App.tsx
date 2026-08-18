import { listen } from "@tauri-apps/api/event";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { AmbientBackground } from "./components/AmbientBackground";
import { PermissionGate } from "./components/PermissionGate";
import { Sidebar } from "./components/Sidebar";
import { Titlebar } from "./components/Titlebar";
import { UpdateBanner } from "./components/UpdateBanner";
import { useUpdater } from "./lib/updater";
import { todayISO } from "./lib/format";
import type { View } from "./lib/types";
import { AppDetailModal } from "./views/AppDetailModal";
import { Apps } from "./views/Apps";
import { DayDetail } from "./views/DayDetail";
import { Insights } from "./views/Insights";
import { Merge } from "./views/Merge";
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
  apps: "Apps",
  insights: "Insights",
  timeline: "Timeline",
  merge: "Merge",
  settings: "Settings",
};

export default function App() {
  const [view, setView] = useState<View>("today");
  const [detailApp, setDetailApp] = useState<number | null>(null);
  const [dayDate, setDayDate] = useState<string>(() => todayISO());
  const [animPaused, setAnimPaused] = useState(false);
  const { banner: updateBanner } = useUpdater();
  const [hidden, setHidden] = useState(false);

  const openDay = (date: string) => {
    setDayDate(date);
    setView("day");
  };

  /*
   * Two distinct levels of "not being looked at", because they need different
   * treatment in a tray app that runs 24/7:
   *
   *  animPaused — window is merely unfocused. Everything freezes on its
   *    current frame; the layers stay so alt-tabbing back is instant.
   *  hidden — window is closed to the tray. Nothing is visible, so the
   *    expensive layers (blurred ambient blobs, the WebGL canvas) unmount
   *    entirely. Pausing animations is NOT enough here: a paused compositor
   *    layer still costs GPU, measured at ~15% of this machine's GPU with the
   *    window hidden, which is unacceptable for something always running.
   *
   * WebView2 fires neither blur nor visibilitychange when Tauri hides the
   * window, hence the explicit orbit://hidden event from Rust.
   */
  useEffect(() => {
    const pause = () => setAnimPaused(true);
    const resume = () => {
      setAnimPaused(false);
      setHidden(false);
    };
    const vis = () => (document.hidden ? pause() : resume());
    window.addEventListener("blur", pause);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", vis);
    const unHidden = listen<boolean>("orbit://hidden", (e) => {
      setHidden(e.payload);
      setAnimPaused(e.payload);
    });
    return () => {
      window.removeEventListener("blur", pause);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", vis);
      unHidden.then((f) => f());
    };
  }, []);

  return (
    <div className="relative flex h-full flex-col">
      <AmbientBackground paused={animPaused} hidden={hidden} />
      <Titlebar />
      <PermissionGate>
      <div className="relative z-10 flex min-h-0 flex-1">
        <Sidebar
          view={view}
          onNavigate={setView}
          animPaused={animPaused}
          hidden={hidden}
          updateBadge={updateBanner}
        />
        <main className="min-w-0 flex-1 overflow-y-auto px-6 pt-1">
          <UpdateBanner />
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
              {view === "today" && (
                <Today
                  onOpenApp={setDetailApp}
                  onOpenDay={openDay}
                  animPaused={animPaused}
                  hidden={hidden}
                />
              )}
              {view === "day" && (
                <DayDetail date={dayDate} onChangeDate={setDayDate} onOpenApp={setDetailApp} />
              )}
              {view === "week" && <Week onOpenApp={setDetailApp} onOpenDay={openDay} />}
              {view === "month" && <Month onOpenDay={openDay} />}
              {view === "apps" && <Apps onOpenApp={setDetailApp} />}
              {view === "insights" && <Insights onOpenDay={openDay} />}
              {view === "timeline" && (
                <Timeline onOpenDay={openDay} onOpenApp={setDetailApp} />
              )}
              {view === "merge" && <Merge />}
              {view === "settings" && <Settings />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      </PermissionGate>
      <AppDetailModal appId={detailApp} onClose={() => setDetailApp(null)} />
    </div>
  );
}
