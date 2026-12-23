// One version number, kept the same in every file that holds it.
//   node scripts/version.mjs set 0.2.0     change it everywhere
//   node scripts/version.mjs check [tag]   fail if files (or the tag) disagree
//   node scripts/version.mjs notes         print this version's changelog entry
import fs from "node:fs";

const files = {
  "package.json": /("version": ")([^"]+)(")/,
  "src-tauri/tauri.conf.json": /("version": ")([^"]+)(")/,
  "Cargo.toml": /(\[workspace\.package\]\r?\nversion = ")([^"]+)(")/,
};
const read = (f) => fs.readFileSync(f, "utf8");
const versions = Object.entries(files).map(([f, re]) => [f, read(f).match(re)?.[2]]);
const current = versions[0][1];
const [command, value] = process.argv.slice(2);

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

if (command === "set") {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(value ?? "")) fail("Give a version such as 0.2.0");
  for (const [f, re] of Object.entries(files)) {
    fs.writeFileSync(f, read(f).replace(re, `$1${value}$3`));
  }
  console.log(`Set to ${value}. Run "npm install" and "cargo check" to update the lockfiles.`);
} else if (command === "check") {
  if (versions.some(([, v]) => v !== current)) fail(`Versions differ: ${JSON.stringify(versions)}`);
  if (value && value !== `v${current}`) fail(`Tag ${value} does not match version ${current}`);
  console.log(current);
} else if (command === "notes") {
  const entry = read("CHANGELOG.md")
    .split(/^## /m)
    .find((s) => s.startsWith(`${current} `));
  if (!entry) fail(`CHANGELOG.md has no entry for ${current}`);
  const warning =
    "> **This installer is not signed.** Windows will show a warning. Compare the file with SHA256SUMS.txt before running it.";
  console.log(`${warning}\n\n${entry.split("\n").slice(1).join("\n").trim()}`);
} else fail("Use: set <version>, check [tag] or notes");
