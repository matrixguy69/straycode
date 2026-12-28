import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { count } from "./count.js";

const cli = fileURLToPath(new URL("cli.js", import.meta.url));
let folder;

before(async () => {
  folder = await mkdtemp(join(tmpdir(), "howbig-"));
  await mkdir(join(folder, "src"));
  await mkdir(join(folder, "node_modules"));
  await writeFile(join(folder, "src", "a.js"), "one\ntwo\nthree\n");
  await writeFile(join(folder, "src", "b.js"), "one\ntwo");
  await writeFile(join(folder, "README.md"), "hello\n");
  await writeFile(join(folder, "picture.png"), "\0\0\0");
  await writeFile(join(folder, "node_modules", "big.js"), "not mine\n");
});
after(() => rm(folder, { recursive: true, force: true }));

test("counts lines by type and leaves out what is not yours", async () => {
  assert.deepEqual(await count(folder), [
    { type: ".js", files: 2, lines: 5 },
    { type: ".md", files: 1, lines: 1 },
  ]);
});

test("the command takes its options", () => {
  const run = (...args) => execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  assert.equal(JSON.parse(run(folder, "--json", "--top", "1")).length, 1);
  assert.match(run(folder), /\.js +2 +5 +#+/);
  assert.match(run("--help"), /Usage:/);
  assert.match(run("--version"), /^\d+\.\d+\.\d+/);
});

test("mistakes are explained and fail", () => {
  for (const args of [["--top", "0"], ["--nope"], [join(folder, "missing")]]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /^howbig: /);
  }
});
