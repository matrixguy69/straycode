#!/usr/bin/env node
import { parseArgs } from "node:util";
import { count } from "./count.js";
import pkg from "./package.json" with { type: "json" };

const HELP = `howbig: how many lines are in a project

Usage: howbig [folder] [options]

  -t, --top <n>   show only the n biggest file types
      --json      print JSON, for other programs
  -h, --help      show this text
  -v, --version   show the version`;

function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      top: { type: "string", short: "t" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (positionals.length > 1) throw new Error("Give one folder, not several.");
  const top = values.top === undefined ? Infinity : Number(values.top);
  if (values.top !== undefined && !(Number.isInteger(top) && top > 0)) {
    throw new Error("--top needs a whole number above 0.");
  }
  return { ...values, top, folder: positionals[0] ?? "." };
}

function table(rows) {
  if (!rows.length) return "No text files there.";
  const most = rows[0].lines || 1;
  const width = Math.max(4, ...rows.map((r) => r.type.length));
  const line = (type, files, lines, bar = "") =>
    `${type.padEnd(width)}  ${String(files).padStart(6)}  ${String(lines).padStart(8)}  ${bar}`.trimEnd();
  return [
    line("type", "files", "lines"),
    ...rows.map((r) => line(r.type, r.files, r.lines, "#".repeat(Math.round((r.lines / most) * 20)))),
  ].join("\n");
}

try {
  const { help, version, json, top, folder } = options();
  if (help) console.log(HELP);
  else if (version) console.log(pkg.version);
  else {
    const rows = (await count(folder)).slice(0, top);
    console.log(json ? JSON.stringify(rows, null, 2) : table(rows));
  }
} catch (error) {
  const why = error.code === "ENOENT" || error.code === "ENOTDIR" ? "There is no such folder." : error.message;
  console.error(`howbig: ${why}\nTry: howbig --help`);
  process.exitCode = 1;
}
