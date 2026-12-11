import { render } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { App } from "./App";
import { openConstruction } from "./construction";
import { Glow } from "./Glow";
import { Overlay, WIDGETS, type Widget } from "./Overlay";
import "./styles.css";

// `pnpm dev` in a plain browser has no Tauri shell: fill it with made-up data (src/preview).
if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
  await (await import("./preview/mock")).installPreview();
  // `?construction=0` opens what is under construction, on the preview's made-up data.
  if (new URLSearchParams(location.search).get("construction") === "0") openConstruction();
}

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");
// The overlay's widgets and the glow load the same page, each in its own window.
const label = getCurrentWindow().label;
const widget = (Object.keys(WIDGETS) as Widget[]).find((w) => label === `overlay-${w}`);
if (widget) {
  document.documentElement.classList.add("overlay-window");
  render(() => <Overlay widget={widget} />, root);
} else if (label === "glow") {
  document.documentElement.classList.add("glow-window");
  render(() => <Glow />, root);
} else {
  render(() => <App />, root);
}
