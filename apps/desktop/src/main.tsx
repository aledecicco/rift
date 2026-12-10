import { render } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { App } from "./App";
import { Overlay } from "./Overlay";
import "./styles.css";

// `pnpm dev` in a plain browser has no Tauri shell: fill it with made-up data (src/preview).
if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) {
  await (await import("./preview/mock")).installPreview();
}

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");
// The overlay window loads the same page.
if (getCurrentWindow().label === "overlay") {
  document.documentElement.classList.add("overlay-window");
  render(() => <Overlay />, root);
} else {
  render(() => <App />, root);
}
