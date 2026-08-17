import ReactDOM from "react-dom/client";
import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import "./styles.css";
import App from "./App";
import { OrbitProvider } from "./lib/store";
import { UpdaterProvider } from "./lib/updater";

// No StrictMode: its dev-only double-mount force-loses the day ring's WebGL
// context and hands the remount a dead canvas (white square). Production
// behavior is identical either way; the tradeoff is losing double-render
// checks in dev.
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <OrbitProvider>
    <UpdaterProvider>
      <App />
    </UpdaterProvider>
  </OrbitProvider>,
);
