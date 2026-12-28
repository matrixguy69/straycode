import "@fontsource-variable/jetbrains-mono/wght.css";
import "./styles.css";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ownWindow } from "./lib/ownWindow";
import { lessMotion } from "./lib/smooth";
import { boot, bootPanel, prepareToClose } from "./state/actions";
import { joinWindows } from "./state/secret";
import { get } from "./state/store";

// Only the main window says hello.
if (ownWindow) document.getElementById("hello")?.remove();
joinWindows(!!ownWindow);
createRoot(document.getElementById("root")!).render(<App />);
void (ownWindow ? bootPanel(ownWindow) : boot()).finally(() => {
  // The cat has drawn itself by then. A slow start is never made slower.
  const hello = document.getElementById("hello");
  const left = lessMotion() || ownWindow ? 0 : Math.max(0, 620 - performance.now());
  setTimeout(() => {
    hello?.classList.add("gone");
    setTimeout(() => hello?.remove(), 240);
  }, left);
});

let closing = false;
void getCurrentWindow().onCloseRequested(async (event) => {
  // With no project open there is nothing to save, so let the window close.
  if (!get().project || ownWindow) return;
  event.preventDefault();
  if (closing) return;
  closing = true;
  try {
    if (await prepareToClose()) await getCurrentWindow().destroy();
  } finally {
    closing = false;
  }
});
