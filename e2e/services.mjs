// Services on the internet, in the real Windows app. Nothing leaves this PC: a
// stand-in speaks OpenRouter's protocol, and another one Ollama's.
// Usage: node e2e/services.mjs [path to straycode.exe] [folder for screenshots]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { askFirst, clear, launch, picture } from "./driver.mjs";

const exe = process.argv[2] ?? "target/release/straycode.exe";
const shots = process.argv[3];
const work = fs.mkdtempSync(path.join(os.tmpdir(), "patchbay-services-"));
const data = path.join(work, "data");
const root = path.join(data, "Sample project");
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, "a.js"), "let a = 1;\n");
const onDisk = () => fs.readFileSync(path.join(root, "a.js"), "utf8");

const KEY = "sk-or-test-hunter2hunter2";
const problems = [];
const json = (res, value, status = 200, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(value));
};
const listen = (port, handle) =>
  new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => {
        body += d;
      });
      req.on("end", () => handle(req, body, res));
    });
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });

// ---------- A stand-in for OpenRouter ----------

const script = [];
const asked = [];
let limited = 3;
const model = (id, read, write) => ({
  id,
  name: id,
  context_length: 128_000,
  supported_parameters: ["tools"],
  pricing: { prompt: read, completion: write, request: "0" },
});
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const cloud = [];
/** A stand-in for Cloudflare, at the same address but with its own paths. */
const cloudflare = (req, body, res) => {
  if (req.headers.authorization !== `Bearer ${KEY}`)
    return json(res, { errors: [{ code: 9106, message: "Authentication failed" }] }, 400);
  const start = `/client/v4/accounts/${ACCOUNT}/ai`;
  if (req.url.startsWith(`${start}/models/search`)) {
    const property = (property_id, value) => ({ property_id, value });
    const able = [property("context_window", "131072"), property("function_calling", "true")];
    return json(res, {
      success: true,
      result: [
        { name: "@cf/maker/able", properties: able },
        { name: "@cf/maker/unable", properties: [] },
      ],
    });
  }
  assert.equal(req.url, `${start}/v1/chat/completions`);
  cloud.push(JSON.parse(body));
  const message = "You have used up your daily free allocation of 10,000 neurons.";
  if (cloud.length > 1) return json(res, { errors: [{ code: 3036, message }] }, 429);
  say("Hello from the cloud.")(res);
};
/** What came to the stand-in for Kilo. */
const kilo = [];
/** The sign-in for apps: the challenge it was shown, and the code it gave. */
const signIn = { challenge: null, code: "stand-in-code", exchanged: 0 };
const router = await listen(0, (req, body, res) => {
  if (req.url.startsWith("/client/")) return cloudflare(req, body, res);
  if (req.url.startsWith("/auth?")) {
    const q = new URL(req.url, "http://x").searchParams;
    assert.equal(q.get("code_challenge_method"), "S256");
    signIn.challenge = q.get("code_challenge");
    const back = new URL(q.get("callback_url"));
    assert.equal(back.hostname, "localhost");
    // The user signs in at OpenRouter, which sends the browser back with a code.
    back.searchParams.set("code", signIn.code);
    res.writeHead(302, { Location: back.href.replace("localhost", "127.0.0.1") });
    return res.end();
  }
  if (req.url === "/api/v1/auth/keys") {
    const sent = JSON.parse(body);
    const hash = createHash("sha256").update(sent.code_verifier).digest("base64url");
    if (sent.code !== signIn.code || hash !== signIn.challenge)
      return json(res, { error: "wrong code or verifier" }, 403);
    signIn.exchanged++;
    return json(res, { key: KEY });
  }
  // Kilo's free models answer without any key.
  if (req.url === "/api/gateway/models")
    return json(res, {
      data: [
        model("free/one:free", "0", "0"),
        model("free/two:free", "0", "0"),
        model("costly/big", "0.000003", "0.000015"),
      ],
    });
  if (req.url === "/api/gateway/chat/completions") {
    kilo.push({ body: JSON.parse(body), key: req.headers.authorization });
    return say("Hello without a key.")(res);
  }
  const signed = req.headers.authorization === `Bearer ${KEY}`;
  if (req.url.startsWith("/api/v1/models"))
    return json(res, {
      data: [
        model("maker/small:free", "0", "0"),
        model("maker/other:free", "0", "0"),
        model("maker/big", "0.000003", "0.000015"),
      ],
    });
  if (!signed) return json(res, { error: { code: 401, message: `Bad key ${KEY}` } }, 401);
  if (req.url === "/api/v1/key")
    return json(res, {
      data: { limit_remaining: null, free_model_daily_requests: { used: limited, limit: 50 } },
    });
  asked.push(JSON.parse(body));
  limited++;
  const next = script.shift();
  if (!next) return json(res, { error: { message: "the script is over" } }, 500);
  next(res);
});
const stream = (parts) => (res) => {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.write(": OPENROUTER PROCESSING\n\n");
  for (const p of parts) res.write(`data: ${JSON.stringify(p)}\n\n`);
  res.end("data: [DONE]\n\n");
};
const usage = { choices: [], usage: { prompt_tokens: 900, completion_tokens: 20 } };
const say = (text) =>
  stream([
    { choices: [{ delta: { content: text } }] },
    { choices: [{ delta: {}, finish_reason: "stop" }] },
    usage,
  ]);
const call = (name, args) => {
  const text = JSON.stringify(args);
  const piece = (f, id) => ({
    choices: [{ delta: { tool_calls: [{ index: 0, id, function: f }] } }],
  });
  return stream([
    piece({ name, arguments: text.slice(0, 5) }, "x1"),
    piece({ arguments: text.slice(5) }),
    { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
    usage,
  ]);
};

// ---------- A stand-in for Ollama ----------

const local = [];
const ollama = await listen(11503, (req, body, res) => {
  if (req.url === "/api/tags") return json(res, { models: [{ name: "scripted:1b", size: 1e9 }] });
  if (req.url === "/api/show") return json(res, { capabilities: ["completion", "tools"] });
  if (req.url !== "/api/chat") return json(res, {});
  local.push(JSON.parse(body));
  res.end(
    `${JSON.stringify({ message: { content: "Here on this PC, all is well." }, done: true, done_reason: "stop", prompt_eval_count: 900, eval_count: 9 })}\n`,
  );
}).catch(() => {
  console.error("Port 11503 is in use. Close what uses it first: this test needs the port.");
  process.exit(2);
});

/** Every file the app and its web view have written. */
function* files(folder) {
  for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
    const at = path.join(folder, e.name);
    if (e.isDirectory()) yield* files(at);
    else yield at;
  }
}
const readable = (text) => {
  const found = [];
  for (const f of files(work)) {
    let bytes;
    try {
      bytes = fs.readFileSync(f);
    } catch {
      continue; // Held by the web view. Looked at again after the app has closed.
    }
    if (bytes.includes(text) || bytes.includes(Buffer.from(text, "utf16le"))) found.push(f);
  }
  return found;
};

// ---------- The test ----------

const step = (name) => console.log(`- ${name}`);
const shot = (page, name) => picture(page, shots, name);
const address = `http://127.0.0.1:${router.address().port}`;
const app = await launch({
  exe,
  work,
  data,
  port: 9347,
  problems,
  env: {
    PATCHBAY_TEST_ORIGIN: address,
    PATCHBAY_TEST_PER_MINUTE: "cloudflare=2",
    OLLAMA_HOST: "127.0.0.1:11503",
  },
});
let failed = true;
try {
  const { page } = app;
  const button = (name, exact = true) => page.getByRole("button", { name, exact });
  const dialog = page.getByRole("dialog");
  const pick = async (name) => {
    await button(/^Model:/, false).click();
    await page.getByRole("menuitem", { name }).click();
  };
  const reply = page.getByRole("textbox", { name: "Message the agent" });
  const toServices = async () => {
    await page.keyboard.press("Control+,");
    await button("Services").click();
  };

  step("explains what a service means before it takes a key");
  await button(/Try the sample project/, false).click();
  await page.getByRole("heading", { name: "What should we do in Sample project?" }).waitFor();
  await askFirst(page);
  await page.getByRole("textbox", { name: "Describe the task" }).waitFor();
  await toServices();
  await page.getByText("Not possible for now").waitFor();
  await shot(page, "services-1-empty");
  await button("Connect OpenRouter").click();
  await dialog.getByText("Only people aged 18 or older.", { exact: false }).waitFor();
  await dialog.getByText("leave this PC", { exact: false }).waitFor();
  await dialog.getByRole("textbox", { name: "Key" }).fill("sk-wrong-key");
  const connect = dialog.getByRole("button", { name: "Connect", exact: true });
  assert.ok(await connect.isDisabled(), "it must not connect without consent");
  await dialog.getByRole("checkbox", { name: /terms/ }).check();
  await connect.click();
  await dialog.getByText("doesn't accept the key", { exact: false }).waitFor();
  await shot(page, "services-2-connect");

  step("signs in with one click, no key to copy, and says what OpenRouter reports");
  await dialog.getByRole("textbox", { name: "Key" }).fill("");
  await dialog.getByRole("button", { name: "Sign in with OpenRouter" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(signIn.exchanged, 1, "the code was traded once, with the right secret");
  await page
    .getByText("2 free models that can work as an agent, 1 paid", { exact: false })
    .waitFor();
  await page.getByText("3 of 50 used today, as reported by OpenRouter").waitFor();
  await shot(page, "services-3-connected");
  await button("Back to app").click();

  step("a free model works on a task, and can't turn into a paid one");
  await button(/^Model:/, false).click();
  assert.equal(await page.getByRole("menuitem", { name: /maker\/big/ }).count(), 0);
  await shot(page, "services-4-models");
  await page.getByRole("menuitem", { name: /maker\/small:free/ }).click();
  script.push(
    call("edit_file", { path: "a.js", old_text: "let a = 1;", new_text: "let a = 2;" }),
    (res) => json(res, { error: { message: "slow down" } }, 429, { "Retry-After": "3" }),
    say("Changed a to 2."),
    say("There is nothing to test."),
  );
  await page.getByRole("textbox", { name: "Describe the task" }).fill("Set a to 2");
  await button("Send").click();
  await button("Allow").click();
  await page.getByText(/asked for a pause of \d s/).waitFor();
  await shot(page, "services-5-pause");
  await page.getByText("There is nothing to test.").waitFor({ timeout: 20_000 });
  assert.equal(onDisk(), "let a = 2;\n");
  for (const body of asked) {
    assert.equal(body.model, "maker/small:free");
    assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0, request: 0 });
    assert.equal(body.provider.data_collection, "deny");
    assert.ok(!JSON.stringify(body).includes(KEY));
  }
  const last = asked.at(-1).messages;
  const calls = last.find((m) => m.tool_calls);
  assert.ok(last.some((m) => m.tool_call_id === calls.tool_calls[0].id));

  step("when the service fails, nothing is lost and a model on this PC goes on");
  // Sent right as the run ends, on purpose: the message must not get lost.
  script.push((res) => json(res, { error: { message: `upstream ${KEY}` } }, 502));
  await reply.fill("Is it right?");
  await page.keyboard.press("Enter");
  await page.getByText(/OpenRouter has a problem of its own: upstream \[key\]/).waitFor();
  await pick(/^scripted:1b/);
  await button("Continue").last().click();
  await page.getByText("Here on this PC, all is well.").waitFor();
  await page.getByText("scripted:1b at Ollama goes on").waitFor();
  const told = local.at(-1).messages;
  for (const text of ["Set a to 2", "Changed a to 2.", "Is it right?"])
    assert.ok(
      told.some((m) => m.content === text),
      text,
    );
  await shot(page, "services-6-switched");

  step("a task that stayed on this PC does not leave it without a question");
  const fresh = async (text) => {
    await page.keyboard.press("Control+N");
    await page.getByRole("textbox", { name: "Describe the task" }).fill(text);
    await button("Send").click();
    await page.getByText("Here on this PC, all is well.").first().waitFor();
    await button(/^Model:/, false).waitFor();
  };
  await fresh("Stay here");
  await pick(/maker\/other:free/);
  await dialog.getByText("Send this task to OpenRouter?").waitFor();
  await shot(page, "services-7-question");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await button("Model: scripted:1b").waitFor();
  await pick(/maker\/other:free/);
  await dialog.getByRole("button", { name: "Use maker/other:free" }).click();
  await button("Model: other, at OpenRouter").waitFor();
  script.push(say("Now from far away."));
  await reply.fill("Go on");
  await page.keyboard.press("Enter");
  await page.getByText("Now from far away.").waitFor();

  step("a second provider adds its free amount, and says when it is used up");
  await toServices();
  await button("Connect Cloudflare Workers AI").click();
  await dialog.getByText("Only people aged 18 or older.", { exact: false }).waitFor();
  await dialog.getByRole("checkbox", { name: /terms/ }).check();
  await dialog.getByRole("textbox", { name: "Key" }).fill("wrong");
  await dialog.getByRole("textbox", { name: "Account ID" }).fill("too short");
  await connect.click();
  await dialog.getByText("Enter your account ID", { exact: false }).waitFor();
  await dialog.getByRole("textbox", { name: "Account ID" }).fill(ACCOUNT);
  await connect.click();
  await dialog.getByText("Check the account ID too.", { exact: false }).waitFor();
  await shot(page, "services-9-cloudflare");
  await dialog.getByRole("textbox", { name: "Key" }).fill(KEY);
  await connect.click();
  await dialog.waitFor({ state: "detached" });
  await button("Back to app").click();
  await pick(/@cf\/maker\/able.*Free up to a daily amount/);
  await reply.fill("And you?");
  await page.keyboard.press("Enter");
  await page.getByText("Hello from the cloud.").waitFor();
  await reply.fill("Once more");
  await page.keyboard.press("Enter");
  await page.getByText(/your free amount is used up. It is renewed in about/).waitFor();
  assert.equal(cloud[0].model, "@cf/maker/able");
  assert.ok(cloud[0].provider === undefined, "wishes only OpenRouter knows");
  const limit = page.getByRole("dialog");
  await limit.getByText("The free amount at Cloudflare Workers AI is used up").waitFor();
  await limit.getByText("Nothing is lost", { exact: false }).waitFor();
  await shot(page, "services-10-used-up");
  await limit.getByRole("button", { name: "Not now" }).click();
  await limit.waitFor({ state: "detached" });

  step("the app keeps to a limit per minute itself, and says why it waits");
  // The test lowers Cloudflare's published limit to 2 a minute.
  await reply.fill("Try again");
  await page.keyboard.press("Enter");
  await page
    .getByText(/Cloudflare Workers AI allows 2 requests a minute. Asking again in \d+ s/)
    .waitFor();
  await shot(page, "services-10b-pacing");
  await button("Stop").click();
  await page.getByRole("heading", { name: "Stopped" }).waitFor();
  assert.equal(cloud.length, 2, "nothing was sent while it waited");

  step("Free Auto picks a free model, says why, and goes on elsewhere when it is used up");
  await page.keyboard.press("Control+N");
  await pick(/^Free Auto/);
  await page
    .getByRole("textbox", { name: "Describe the task" })
    .fill("Fix the wrong number in a.js");
  await shot(page, "services-11-auto");
  const localBefore = local.length;
  script.push(
    call("edit_file", { path: "a.js", old_text: "let a = 2;", new_text: "let a = 3;" }),
    (res) => {
      limited = 50;
      json(res, { error: { message: "Rate limit exceeded: free-models-per-day" } }, 429);
    },
  );
  await button("Send").click();
  await button("Allow").click();
  await page.getByText("Here on this PC, all is well.").last().waitFor();
  // Why it was this model is told to those who ask.
  await page.getByRole("button", { name: "About this answer" }).last().click();
  await page
    .getByText(/Free Auto chose scripted:1b at Ollama/)
    .first()
    .waitFor();
  await page
    .getByText(/can't go on: its free amount is used up/)
    .first()
    .waitFor();
  await page.keyboard.press("Escape");
  await page.getByText("Used up").first().waitFor();
  await shot(page, "services-12-switched");
  assert.equal(onDisk(), "let a = 3;\n");
  // The model that took over knows what the first one did.
  const handed = local[localBefore].messages;
  assert.ok(handed.some((m) => m.content === "Fix the wrong number in a.js"));
  assert.ok(handed.some((m) => m.tool_calls?.[0].function.name === "edit_file"));
  assert.ok(local[localBefore].options.num_ctx <= 16_384, "this PC's memory counts");

  step("usage says what is left, and how sure that is");
  await page.getByRole("button", { name: /^OpenRouter: / }).click();
  const at = (name) => page.getByRole("listitem", { name });
  await at("OpenRouter").getByText("Reported").waitFor();
  await at("OpenRouter").getByText("Used up", { exact: true }).waitFor();
  await at("Cloudflare Workers AI")
    .getByText(/Renewed in \d+ h/)
    .waitFor();
  await at("Ollama").getByText("No limit").waitFor();
  await page
    .getByRole("list", { name: "Biggest tasks" })
    .getByText("Fix the wrong number in a.js")
    .waitFor();
  await page.waitForTimeout(400);
  await shot(page, "services-13-usage");
  await page.setViewportSize({ width: 1200, height: 1900 });
  await page.waitForTimeout(500);
  await shot(page, "services-13b-usage-whole");
  await page.setViewportSize({ width: 1200, height: 780 });
  await page.setViewportSize({ width: 720, height: 480 });
  await shot(page, "services-14-small");
  await page.setViewportSize({ width: 1200, height: 780 });
  await page.getByRole("combobox", { name: "Service" }).selectOption({ label: "OpenRouter" });
  await page.getByRole("list", { name: "Models" }).waitFor();
  assert.equal(
    await page.getByRole("list", { name: "Models" }).getByText("scripted:1b").count(),
    0,
  );
  await button("Back to app").click();

  step("paid models appear only after the user allows them");
  await toServices();
  await page.getByRole("switch", { name: "Allow models that cost money" }).check();
  await button("Back to app").click();
  await button(/^Model:/, false).click();
  await page.getByRole("menuitem", { name: /maker\/big\).*\$3 read, \$15 written/ }).waitFor();
  await page.keyboard.press("Escape");

  step("other services are checked before anything is sent to them");
  await toServices();
  await button("Models").click();
  await page.getByText("Where your models run").waitFor();
  await page.waitForTimeout(300);
  await shot(page, "services-13c-models");
  await button("Appearance").click();
  await page.getByRole("radio", { name: "Pink" }).check({ force: true });
  await page.waitForTimeout(300);
  await shot(page, "services-13d-appearance");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), "pink");
  await page.getByRole("radio", { name: "The theme's own" }).check({ force: true });
  await button("Services").click();
  // Paid services are apart, and say plainly that they charge.
  await page.getByRole("heading", { name: "Paid, with your own account" }).waitFor();
  await button("Connect OpenAI").click();
  await dialog.getByText("charges my account for every request", { exact: false }).waitFor();
  await shot(page, "services-7b-paid");
  await dialog.getByRole("button", { name: "Close" }).click();
  await button("Connect another service").click();
  // Programs on this PC are one click away.
  await dialog.getByRole("button", { name: "LM Studio" }).click();
  assert.equal(
    await dialog.getByRole("textbox", { name: "Address" }).inputValue(),
    "http://localhost:1234/v1",
  );
  await dialog.getByRole("textbox", { name: "Name" }).fill("My server");
  const where = dialog.getByRole("textbox", { name: "Address" });
  for (const [bad, why] of [
    ["http://api.example.com/v1", /Only addresses that start with https/],
    ["https://api.groq.com/openai/v1", /does not connect to Groq for now/],
    ["https://openrouter.ai/api/v1", /has its own entry/],
  ]) {
    await where.fill(bad);
    await dialog.getByRole("checkbox", { name: /terms/ }).check();
    await connect.click();
    await dialog.getByRole("alert").getByText(why).waitFor();
  }
  await where.fill(`${address}/api/v1`);
  assert.equal(
    await dialog.getByRole("checkbox", { name: /terms/ }).count(),
    0,
    "nothing to agree to on this PC",
  );
  await shot(page, "services-8-own");
  await connect.click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("heading", { name: "My server" }).waitFor();

  step('"Only models on this PC" closes the way out');
  await page.getByRole("switch", { name: "Only models on this PC" }).check();
  await button("Back to app").click();
  await button(/^Model:/, false).click();
  const menu = page.getByRole("menuitem", { name: /maker\/small:free.*Only models on this PC/ });
  assert.ok(await menu.first().isDisabled());
  await page.keyboard.press("Escape");
  const before = asked.length;
  const tries = await page.evaluate(async (address) => {
    const invoke = (cmd, args) =>
      window.__TAURI_INTERNALS__.invoke(cmd, args).then(
        () => "allowed",
        (e) => `refused: ${e?.message ?? e}`,
      );
    const setup = { name: "x", address: "https://evil.example/v1", key: "k", agreed: true };
    const out = {
      runAway: await invoke("run_task", { id: 1, task: 2, options: {}, said: { message: "x" } }),
      connect: await invoke("connect_service", { setup }),
      account: await invoke("service_account", { service: "openrouter" }),
      page: await invoke("open_service_page", { service: "https://evil.example", terms: true }),
      noName: await invoke("remove_service", { service: "../../patchbay" }),
    };
    await invoke("set_local_only", { on: false });
    out.noConsent = await invoke("connect_service", { setup: { ...setup, agreed: false } });
    // The saved key must not follow to another address.
    out.moved = await invoke("connect_service", {
      setup: { ...setup, id: "openrouter", address, key: null, agreed: false },
    });
    return out;
  }, address);
  for (const [name, result] of Object.entries(tries)) {
    assert.match(result, /^refused/, name);
    assert.doesNotMatch(result, /invalid args|missing required key/, name);
  }
  assert.equal(asked.length, before, "something was sent");

  step("disconnecting deletes the key");
  const keyFile = path.join(data, "keys", "openrouter.key");
  assert.ok(fs.existsSync(keyFile));
  await toServices();
  await button("Disconnect").first().click();
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  await page
    .getByRole("heading", { name: "OpenRouter", exact: true })
    .waitFor({ state: "detached" });
  assert.ok(!fs.existsSync(keyFile));

  step("a service is found by typing, and its free models work without any key");
  const search = page.getByRole("textbox", { name: "Search services" });
  const tiles = page.getByRole("button", { name: /^Connect / });
  const many = await tiles.count();
  assert.ok(many > 50, `only ${many} services`);
  const logos = await page
    .locator("img")
    .evaluateAll((all) => all.map((i) => [i.src, i.complete && i.naturalWidth > 0]));
  assert.ok(logos.length > 10, `only ${logos.length} logos in colour`);
  for (const [src, there] of logos) assert.ok(there, `${src} did not load`);
  await button("Connectors").click();
  await page.getByText("Ready to add").waitFor();
  await shot(page, "services-15b-connectors");
  await button("Services").click();
  await button("Connect Vercel AI Gateway").scrollIntoViewIfNeeded();
  await shot(page, "services-15c-logos");
  await button("Europe").click();
  await button("Connect Hetzner").waitFor();
  assert.equal(await button("Connect Kilo Gateway").count(), 0);
  await shot(page, "services-15-europe");
  await button("All").click();
  await search.fill("kimi");
  await button("Connect Moonshot AI (Kimi)").waitFor();
  assert.equal(await button("Connect Hetzner").count(), 0);
  await search.fill("nothing like this");
  await button("Add it by its address").waitFor();
  await search.fill("kilo");
  await shot(page, "services-16-search");
  await button("Connect Kilo Gateway").click();
  assert.ok(await connect.isDisabled(), "it must not connect without consent");
  await dialog.getByRole("checkbox", { name: /18 or older.*may learn from my text/ }).check();
  await shot(page, "services-17-no-key");
  await connect.click();
  await dialog.waitFor({ state: "detached" });
  await page.getByText("2 free models that can work as an agent, 1 paid").waitFor();
  await page.getByText("Kilo Gateway is connected already.").waitFor();
  await search.fill("");
  await page.setViewportSize({ width: 720, height: 480 });
  await button("Connect OpenAI").scrollIntoViewIfNeeded();
  await shot(page, "services-17b-small");
  await page.setViewportSize({ width: 1200, height: 780 });
  const allow = page.getByRole("switch", { name: "Allow models that cost money" });
  await allow.click();
  await page.getByText("Paid models need a key.", { exact: false }).waitFor();
  // It moves at once, and back when the core says no.
  await page
    .getByRole("switch", { name: "Allow models that cost money", checked: false })
    .waitFor();
  await shot(page, "services-18-kilo");
  await button("Back to app").click();
  await page.keyboard.press("Control+N");
  await button(/^Model:/, false).click();
  assert.equal(await page.getByRole("menuitem", { name: /costly\/big/ }).count(), 0);
  await page.getByRole("menuitem", { name: /free\/one:free/ }).click();
  await page.getByRole("textbox", { name: "Describe the task" }).fill("Say hello");
  await button("Send").click();
  await page.getByText("Hello without a key.").waitFor();
  assert.ok(kilo.length > 0);
  for (const { body, key } of kilo) {
    assert.equal(key, undefined, "a key was sent");
    assert.equal(body.model, "free/one:free");
  }

  assert.deepEqual(script, [], "the model was asked less often than expected");
  // Refused keys and a failing service are part of the test, not errors.
  assert.deepEqual(problems, [], "errors in the console");
  failed = false;
} catch (e) {
  await shot(app.page, "services-failure").catch(() => {});
  const state = await app.page
    .evaluate(() => {
      const article = document.querySelector("article.chat");
      const area = article?.parentElement;
      return {
        children: article?.children.length,
        text: article?.textContent?.slice(0, 300),
        height: article?.getBoundingClientRect().height,
        scroll: area && [area.scrollTop, area.scrollHeight, area.clientHeight],
      };
    })
    .catch((e) => String(e));
  console.error("conversation:", JSON.stringify(state));
  console.error("console problems:", problems);
  throw e;
} finally {
  app.child.kill();
  await app.exited;
  await app.browser.close().catch(() => {});
  if (!failed) {
    step("the key was never written anywhere in a readable form");
    await new Promise((r) => setTimeout(r, 1500));
    assert.deepEqual(readable(KEY), []);
    console.log("\nAll checks of services passed.");
  }
  router.closeAllConnections();
  ollama.closeAllConnections();
  clear(work);
}
process.exit(0);
