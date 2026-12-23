// Writes the list that tells installed apps about a new version.
//   node scripts/updates.mjs <installer.exe> <https address of that file> [folder]
// Then sign it on your own PC, with the key that never leaves it:
//   npx tauri signer sign -f <key file> <folder>/updates.json
// and put updates.json and updates.json.sig beside the installer.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const [installer, file, folder = "."] = process.argv.slice(2);
if (!installer || !file?.startsWith("https://")) {
  console.error("Use: node scripts/updates.mjs <installer.exe> <https address> [folder]");
  process.exit(1);
}
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
if (!path.basename(installer).includes(version)) {
  console.error(`${path.basename(installer)} is not the installer of version ${version}.`);
  process.exit(1);
}
const bytes = fs.readFileSync(installer);
const list = {
  version,
  file,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  size: bytes.length,
  notes: "What is new is in the changelog.",
};
const to = path.join(folder, "updates.json");
fs.writeFileSync(to, JSON.stringify(list));
console.log(`${to}: version ${version}, ${bytes.length} bytes. Sign it next.`);
