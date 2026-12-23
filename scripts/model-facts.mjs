// Writes config/model-facts.json: how much a model can read at once, and
// whether it uses tools and sees pictures, for services whose own list does not
// say. From models.dev (MIT licence). Run it now and then: node scripts/model-facts.mjs [file]
import { readFileSync, writeFileSync } from "node:fs";

/** Our id: their id. */
const FROM = {
  openai: "openai",
  deepseek: "deepseek",
  xai: "xai",
  vercel: "vercel",
  cerebras: "cerebras",
  moonshotai: "moonshotai",
  alibaba: "alibaba",
  minimax: "minimax",
  xiaomi: "xiaomi",
  poolside: "poolside",
  arcee: "arcee",
  inception: "inception",
  morph: "morph",
  upstage: "upstage",
  sakana: "sakana",
  sarvam: "sarvam",
  together: "togetherai",
  fireworks: "fireworks-ai",
  deepinfra: "deepinfra",
  baseten: "baseten",
  novita: "novita-ai",
  siliconflow: "siliconflow",
  byteplus: "byteplus",
  perplexity: "perplexity-agent",
  coreweave: "wandb",
  digitalocean: "digitalocean",
  modular: "modular",
  gmicloud: "gmicloud",
  ollamacloud: "ollama-cloud",
  nebius: "nebius",
  scaleway: "scaleway",
  ovhcloud: "ovhcloud",
  hetzner: "hetzner",
  huggingface: "huggingface",
  helicone: "helicone",
  nanogpt: "nano-gpt",
  venice: "venice",
};

const file = process.argv[2];
const all = file
  ? JSON.parse(readFileSync(file, "utf8"))
  : await (await fetch("https://models.dev/api.json")).json();
const models = {};
for (const [ours, theirs] of Object.entries(FROM)) {
  const list = Object.values(all[theirs]?.models ?? {}).filter((m) => m.limit?.context > 0);
  if (!list.length) throw new Error(`models.dev has nothing for ${theirs}`);
  models[ours] = Object.fromEntries(
    list
      .map((m) => [
        m.id,
        [m.limit.context, m.tool_call ? 1 : 0, m.modalities?.input?.includes("image") ? 1 : 0],
      ])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}
const lines = Object.entries(models).map(
  ([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`,
);
writeFileSync(
  new URL("../config/model-facts.json", import.meta.url),
  `{
  "note": "[tokens it can read, uses tools, sees pictures]. Used only where the service does not say. From https://models.dev (MIT licence, Copyright (c) 2025 models.dev). Made by scripts/model-facts.mjs.",
  "date": "${new Date().toISOString().slice(0, 10)}",
  "models": {
${lines.join(",\n")}
  }
}
`,
);
console.log(Object.keys(models).length, "services");
