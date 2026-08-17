import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { api } from "./api";

/** Key in the settings table remembering which version the user waved off. */
const DISMISSED_KEY = "dismissed_update_version";
/** Long enough after launch that the first paint and initial queries are done. */
const STARTUP_DELAY_MS = 6000;

export type UpdateStage = "idle" | "checking" | "available" | "downloading" | "ready" | "error";

interface UpdaterState {
  stage: UpdateStage;
  version: string | null;
  notes: string | null;
  /** 0-100 while downloading, null when the server sends no content length. */
  progress: number | null;
  error: string | null;
  /** True only when there's something to show the user right now. */
  banner: boolean;
  checkNow: () => Promise<void>;
  install: () => Promise<void>;
  restart: () => Promise<void>;
  dismiss: () => void;
  /** Last completed check, so Settings can say "up to date" with confidence. */
  lastChecked: Date | null;
  upToDate: boolean;
}

const Ctx = createContext<UpdaterState | null>(null);

export function UpdaterProvider({ children }: { children: React.ReactNode }) {
  const [stage, setStage] = useState<UpdateStage>("idle");
  const [version, setVersion] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [upToDate, setUpToDate] = useState(false);
  // The Update handle can't live in state — it carries a Rust-side resource
  // that must be the same object we later download from.
  const pending = useRef<Update | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => setDismissed(s[DISMISSED_KEY] ?? null))
      .catch(() => {});
  }, []);

  const runCheck = useCallback(async (manual: boolean) => {
    if (manual) setStage("checking");
    setError(null);
    try {
      const update = await check();
      setLastChecked(new Date());
      if (update) {
        pending.current = update;
        setVersion(update.version);
        setNotes(update.body ?? null);
        setUpToDate(false);
        setStage("available");
      } else {
        pending.current = null;
        setVersion(null);
        setUpToDate(true);
        setStage("idle");
      }
    } catch (e) {
      const msg = String(e);
      setLastChecked(new Date());
      // No manifest at the endpoint means nothing newer has been published —
      // which is "up to date", not a fault. The updater reports this the same
      // way whether the release has no latest.json yet or GitHub 404s it.
      if (/release json|releasenotfound/i.test(msg)) {
        pending.current = null;
        setVersion(null);
        setUpToDate(true);
        setStage("idle");
        return;
      }
      // Anything else (offline, TLS, bad signature) is a real failure, but the
      // app has no other network dependency so it never interrupts.
      setError(msg);
      setStage(manual ? "error" : "idle");
    }
  }, []);

  // Check shortly after launch, never blocking first paint.
  useEffect(() => {
    const t = setTimeout(() => runCheck(false), STARTUP_DELAY_MS);
    return () => clearTimeout(t);
  }, [runCheck]);

  const install = useCallback(async () => {
    const update = pending.current;
    if (!update) return;
    setStage("downloading");
    setProgress(null);
    setError(null);
    let total = 0;
    let got = 0;
    try {
      await update.downloadAndInstall((e) => {
        if (e.event === "Started") {
          total = e.data.contentLength ?? 0;
          setProgress(total > 0 ? 0 : null);
        } else if (e.event === "Progress") {
          got += e.data.chunkLength;
          if (total > 0) setProgress(Math.min(100, Math.round((got / total) * 100)));
        } else if (e.event === "Finished") {
          setProgress(100);
        }
      });
      // Installed, but deliberately not relaunched — that's the user's call.
      setStage("ready");
    } catch (e) {
      setError(String(e));
      setStage("error");
    }
  }, []);

  const dismiss = useCallback(() => {
    if (version) {
      setDismissed(version);
      api.setSetting(DISMISSED_KEY, version).catch(() => {});
    }
    setStage("idle");
  }, [version]);

  const value: UpdaterState = {
    stage,
    version,
    notes,
    progress,
    error,
    // Once installed, the restart prompt stays until acted on; an offer that
    // was dismissed for this exact version never comes back.
    banner:
      stage === "downloading" ||
      stage === "ready" ||
      (stage === "available" && version !== dismissed),
    checkNow: () => runCheck(true),
    install,
    restart: () => relaunch(),
    dismiss,
    lastChecked,
    upToDate,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUpdater(): UpdaterState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useUpdater outside provider");
  return v;
}
