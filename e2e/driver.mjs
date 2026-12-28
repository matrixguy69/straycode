// Starts the real app with its own data folder and connects to its web view.
// The app runs on an invisible desktop, see hidden.ps1: it never shows up on
// screen and never takes the mouse or keyboard from whoever uses the PC.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const hidden = fileURLToPath(new URL("./hidden.ps1", import.meta.url));

export async function launch({
  exe,
  work,
  data,
  port,
  problems = [],
  env = {},
  fold = false,
  coder = true,
  // The question of the very first start is answered already. With true it is asked.
  welcome = false,
}) {
  const started = performance.now();
  // On a computer of GitHub nobody can be disturbed, and it may have no second
  // desktop, so the app starts there as it does for everybody else.
  const alone = !!process.env.GITHUB_ACTIONS;
  const starter = spawn(
    alone ? path.resolve(exe) : "powershell",
    alone
      ? []
      : ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", hidden, "-Exe", path.resolve(exe)],
    {
      env: {
        ...process.env,
        // The stand-in models take no memory, so how full this PC is must not matter.
        PATCHBAY_TEST_MEMORY: "32,24,0",
        ...env,
        PATCHBAY_DATA_DIR: data,
        // Without it the app opens on the street, as for everybody.
        ...(coder ? { PATCHBAY_CODER: "1" } : {}),
        WEBVIEW2_USER_DATA_FOLDER: path.join(work, "webview"),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      },
      stdio: ["ignore", "pipe", "inherit"],
      windowsHide: true,
    },
  );
  const exited = new Promise((r) => starter.once("exit", r));
  let said = "";
  starter.stdout.on("data", (d) => {
    said += d;
  });
  const pid = await new Promise((resolve, reject) => {
    if (alone) starter.once("spawn", () => resolve(starter.pid));
    else starter.stdout.once("data", (d) => resolve(Number.parseInt(String(d), 10)));
    starter.once("exit", () => reject(new Error("the app did not start")));
  });
  const child = {
    pid,
    running: () => starter.exitCode === null,
    kill() {
      if (starter.exitCode === null) process.kill(pid);
    },
  };
  // A test that crashes must not leave its invisible app behind.
  process.once("exit", () => child.kill());
  let browser;
  // Windows looks through a program that was only just built before it starts.
  const patience = performance.now() + 30_000;
  while (!browser) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch (e) {
      if (!child.running() || performance.now() > patience) {
        const ended = !child.running();
        child.kill();
        if (!ended) throw e;
        const code = alone ? starter.exitCode : (/exit (-?\d+)/.exec(said)?.[1] ?? "unknown");
        throw new Error(`the app closed by itself right after its start, code ${code}`);
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const page =
    browser.contexts()[0].pages()[0] ?? (await browser.contexts()[0].waitForEvent("page"));
  page.setDefaultTimeout(8000);
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(String(e)));
  await page.getByRole("button", { name: "Close window" }).waitFor({ timeout: 30_000 });
  // Most suites look at single steps after the work is done, so they stay open.
  const again = await page.evaluate(
    async ([fold, welcome]) => {
      const ask = window.__TAURI_INTERNALS__.invoke;
      const old = JSON.parse((await ask("startup")).settings ?? "{}");
      const finished = fold ? "fold" : "open";
      if ((old.finished ?? "fold") === finished && !!old.chosen === !welcome) return false;
      await ask("save_settings", {
        json: JSON.stringify({ since: 11, ...old, chosen: !welcome, finished }),
      });
      return true;
    },
    [fold, welcome],
  );
  if (again) {
    await page.reload();
    await page.getByRole("button", { name: "Close window" }).waitFor({ timeout: 30_000 });
  }
  return { page, browser, child, exited, ms: Math.round(performance.now() - started) };
}

/**
 * Removes a suite's temporary folder. The app and its web view let go of files
 * a moment after they are gone, so it is patient, and a folder that stays says
 * nothing about the app: it never fails a suite.
 */
export function clear(folder) {
  try {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 });
  } catch (e) {
    console.warn(`left behind: ${folder} (${e.code})`);
  }
}

/** The suites want to see each question; the app itself edits without asking at first. */
export async function askFirst(page) {
  await page.getByRole("button", { name: "Edit automatically", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Ask before edits/ }).click();
  await page.getByRole("button", { name: "Ask before edits", exact: true }).waitFor();
}

/** Takes a picture in both themes. Does nothing without a folder. */
export async function picture(page, folder, name) {
  if (!folder) return;
  fs.mkdirSync(folder, { recursive: true });
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const t of ["dark", "light"]) {
    await page.evaluate((v) => {
      document.documentElement.dataset.theme = v;
    }, t);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(folder, `${name}-${t}.png`) });
  }
  await page.evaluate((v) => {
    document.documentElement.dataset.theme = v;
  }, theme);
}

/** What a screen reader could not name, and what runs off the side of the window. */
export const flaws = (page) =>
  page.evaluate(() => {
    const seen = (el) => el.checkVisibility({ checkOpacity: false }) && el.getClientRects().length;
    const named = (el) =>
      el.getAttribute("aria-label")?.trim() ||
      el.getAttribute("aria-labelledby") ||
      el.textContent.trim() ||
      el.labels?.length ||
      el.title;
    const all = [...document.querySelectorAll("button, input:not([type=file]), textarea, select")];
    const mute = all.filter((el) => seen(el) && !named(el)).map((el) => el.outerHTML.slice(0, 120));
    const over = document.documentElement.scrollWidth - innerWidth;
    return [...mute, ...(over > 0 ? [`${over} px too wide at ${innerWidth}`] : [])];
  });
