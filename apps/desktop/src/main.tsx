import { render } from "@solidjs/web";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { App } from "./App";
import { Overlay } from "./Overlay";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");
// The overlay window loads the same page.
if (getCurrentWindow().label === "overlay") {
  document.documentElement.classList.add("overlay-window");
  render(() => <Overlay />, root);
} else {
  render(() => <App />, root);
}
