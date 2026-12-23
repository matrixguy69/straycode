// Runs the agent, tools, branch, app, services, panel, several, busy, pair, live, windows and fresh suites at the same time, each with its own
// stand-in Ollama port, browser port and data folder, and says which passed.
//
//   node e2e/all.mjs [straycode.exe] [folder for screenshots]
//
// For a quick round use a debug build without the installer:
//   npx tauri build --debug --no-bundle   ->  target/debug/straycode.exe
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const exe = process.argv[2] ?? "target/debug/straycode.exe";
const shots = process.argv[3];
const suites = [
  "agent",
  "tools",
  "branch",
  "app",
  "services",
  "panel",
  "several",
  "busy",
  "pair",
  "live",
  "windows",
  "fresh",
  "easy",
];

const run = (name) =>
  new Promise((resolve) => {
    const args = [path.join("e2e", `${name}.mjs`), exe];
    if (shots) args.push(path.join(shots, name));
    const started = Date.now();
    const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      out += d;
    });
    child.on("exit", (code) =>
      resolve({ name, code, out, seconds: Math.round((Date.now() - started) / 1000) }),
    );
  });

// Each suite takes about 600 MB. On a PC that is short of memory or busy, all at
// once makes the app stall and tests fail that are fine.
const freeGb = os.freemem() / 1024 ** 3;
const at = Math.max(
  2,
  Math.min(suites.length, Math.floor(freeGb / 0.8), Math.floor(os.cpus().length / 2)),
);
console.log(`${freeGb.toFixed(1)} GB free: ${at} at a time`);
const results = [];
const waiting = [...suites];
const worker = async () => {
  for (let name = waiting.shift(); name; name = waiting.shift()) results.push(await run(name));
};
await Promise.all(Array.from({ length: at }, worker));
let failed = 0;
for (const r of results) {
  const steps = (r.out.match(/^- /gm) ?? []).length;
  console.log(`${r.code === 0 ? "passed" : "FAILED"}  ${r.name}: ${steps} steps, ${r.seconds} s`);
  if (r.code !== 0) {
    failed++;
    console.log(r.out.split("\n").slice(-25).join("\n"));
  }
}
process.exit(failed ? 1 : 0);
