import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * The window freezes Object.prototype, so that nothing foreign can bend it. The
 * terminal view sets a toString of its own by plain assignment, which a frozen
 * prototype refuses. It is the only place in the library that does.
 */
const xtermAndFrozenObjects = {
  name: "xterm-and-frozen-objects",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!id.replaceAll("\\", "/").includes("@xterm/xterm/lib/xterm.mjs")) return;
    const old = /\b(\w+)\.toString=(\w+);/g;
    if ([...code.matchAll(old)].length !== 1)
      throw new Error("xterm.js has changed: look at xtermAndFrozenObjects in vite.config.ts");
    return {
      code: code.replace(old, 'Object.defineProperty($1,"toString",{value:$2});'),
      map: null,
    };
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), xtermAndFrozenObjects],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/target/**", "**/crates/**"] },
  },
  build: { target: "es2022" },
  // The first use of dates and the like is slow on a busy PC (bug B6).
  test: {
    testTimeout: 20_000,
    environment: "jsdom",
    // One browser stand-in for each worker instead of one for each file: 9 s, not 32.
    pool: "vmThreads",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
