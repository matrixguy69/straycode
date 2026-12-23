// Collects the licences of everything that is inside the app, so the app can
// show them. Run it after a dependency changes:
//   node scripts/licences.mjs          writes src/assets/licences.json
//   node scripts/licences.mjs check    fails if that file is out of date
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const FILE = "src/assets/licences.json";
const isLicence = (name) => /^(licen[cs]e|copying|notice|copyright|unlicense)/i.test(name);

/** The licence texts in a folder. */
function texts(folder) {
  if (!fs.existsSync(folder)) return [];
  const found = [];
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isFile() && isLicence(entry.name)) found.push(fs.readFileSync(full, "utf8"));
    // Some keep them in a folder of that name.
    else if (entry.isDirectory() && /^licen[cs]es$/i.test(entry.name))
      for (const f of fs.readdirSync(full, { withFileTypes: true }))
        if (f.isFile()) found.push(fs.readFileSync(path.join(full, f.name), "utf8"));
  }
  return found
    .map((t) =>
      t
        .replace(/^\uFEFF/, "")
        .replace(/\r\n/g, "\n")
        .trim(),
    )
    .filter(Boolean);
}

/** Interface packages that ship. */
function packages() {
  const { packages } = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
  return Object.entries(packages)
    .filter(([place, p]) => place && !p.dev && !p.optional && fs.existsSync(place))
    .map(([place, p]) => ({
      name: place.split("node_modules/").at(-1),
      version: p.version,
      licence: p.license ?? "",
      home: `https://www.npmjs.com/package/${place.split("node_modules/").at(-1)}`,
      texts: texts(place),
    }));
}

/** Rust crates that end up in the program: no build tools, no test helpers. */
function crates() {
  const all = JSON.parse(
    execFileSync(
      "cargo",
      [
        "metadata",
        "--format-version",
        "1",
        "--locked",
        "--filter-platform",
        "x86_64-pc-windows-msvc",
      ],
      { maxBuffer: 1 << 28, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    ).toString(),
  );
  const nodes = new Map(all.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set(all.workspace_members);
  const next = [...seen];
  for (let id = next.pop(); id; id = next.pop()) {
    for (const dep of nodes.get(id).deps) {
      if (seen.has(dep.pkg) || !dep.dep_kinds.some((k) => k.kind === null)) continue;
      seen.add(dep.pkg);
      next.push(dep.pkg);
    }
  }
  return all.packages
    .filter((p) => seen.has(p.id) && !all.workspace_members.includes(p.id))
    .map((p) => ({
      name: p.name,
      version: p.version,
      licence: p.license ?? "",
      home: p.repository ?? `https://crates.io/crates/${p.name}`,
      by: p.authors.map((a) => a.replace(/\s*<.*>/, "")).join(", "),
      texts: texts(path.dirname(p.manifest_path)),
    }));
}

/** Things that are not packages: lists and drawings we took over. */
const MIT = (holder) => `MIT License

${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const BSD3 = (holder) => `${holder}

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;
const other = [
  {
    name: "Jersey 10 (letters of the titles)",
    version: "",
    licence: "OFL-1.1",
    home: "https://github.com/scfried/soft-type-jersey",
    texts: [
      fs.readFileSync("src/assets/fonts/LICENSE-jersey.txt", "utf8").replace(/\r\n/g, "\n").trim(),
    ],
  },
  {
    name: "Microsoft Edge WebView2 loader",
    version: "",
    licence: "BSD-3-Clause",
    home: "https://www.nuget.org/packages/Microsoft.Web.WebView2",
    texts: [BSD3("Copyright (C) Microsoft Corporation. All rights reserved.")],
  },
  {
    name: "models.dev (facts about models, some logos)",
    version: "",
    licence: "MIT",
    home: "https://github.com/anomalyco/models.dev",
    texts: [MIT("Copyright (c) 2025 models.dev")],
  },
  {
    name: "LobeHub icons (logos of services)",
    version: "1.107.0",
    licence: "MIT",
    home: "https://github.com/lobehub/lobe-icons",
    texts: [MIT("Copyright (c) LobeHub")],
  },
  {
    name: "Simple Icons (logos of services)",
    version: "",
    licence: "CC0-1.0",
    home: "https://github.com/simple-icons/simple-icons",
    texts: [],
  },
];

const seen = new Set();
const all = [...other, ...packages(), ...crates()]
  .filter((p) => !seen.has(`${p.name} ${p.version}`) && seen.add(`${p.name} ${p.version}`))
  .sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));

// A few packages leave their licence out. Its standard words are the same everywhere.
const mozilla = all.flatMap((p) => p.texts).find((t) => t.startsWith("Mozilla Public License"));
for (const p of all.filter((p) => !p.texts.length)) {
  const holder = `Copyright (c) ${p.by || `the authors of ${p.name}`}`;
  if (p.licence === "MIT") p.texts = [MIT(holder)];
  if (p.licence === "BSD-3-Clause") p.texts = [BSD3(holder)];
  if (p.licence === "MPL-2.0" && mozilla) p.texts = [mozilla];
}

// The same words are kept once: most are the same few licences.
const words = [];
const place = new Map();
const parts = all.map(({ texts: own, by: _, ...p }) => ({
  ...p,
  texts: own.map((t) => {
    if (!place.has(t)) place.set(t, words.push(t) - 1);
    return place.get(t);
  }),
}));
const out = `${JSON.stringify({ parts, words })}\n`;
const bare = parts.filter((p) => !p.texts.length);
if (process.argv[2] === "check") {
  const now = fs.existsSync(FILE) ? fs.readFileSync(FILE, "utf8").replace(/\r\n/g, "\n") : "";
  const names = (json) =>
    JSON.parse(json)
      .parts.map((p) => `${p.name} ${p.version}`)
      .join("\n");
  if (!now || names(now) !== names(out)) {
    console.error("The list of licences is out of date. Run: node scripts/licences.mjs");
    process.exit(1);
  }
  console.log(`${parts.length} licences are up to date.`);
} else {
  fs.writeFileSync(FILE, out);
  console.log(`${parts.length} parts, ${words.length} texts, ${Math.round(out.length / 1024)} KB`);
  const kinds = {};
  for (const p of parts) kinds[p.licence] = (kinds[p.licence] ?? 0) + 1;
  console.log(kinds);
  console.log(
    "without a text of their own:",
    bare.map((p) => `${p.name} (${p.licence})`).join(", "),
  );
}
