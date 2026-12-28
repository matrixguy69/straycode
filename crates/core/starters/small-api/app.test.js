import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "./app.js";

const app = createApp();
let base;

before(async () => {
  // Port 0 means any free port.
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  base = `http://localhost:${app.address().port}`;
});
after(() => app.close());

const post = (body, type = "application/json") =>
  fetch(`${base}/notes`, { method: "POST", headers: { "Content-Type": type }, body });

test("a note is added, found, filtered and deleted", async () => {
  const added = await post(JSON.stringify({ text: " Buy milk ", tag: "home" }));
  assert.equal(added.status, 201);
  const note = await added.json();
  assert.deepEqual(note, { id: 1, text: "Buy milk", tag: "home" });

  assert.deepEqual(await (await fetch(`${base}/notes/1`)).json(), note);
  assert.deepEqual(await (await fetch(`${base}/notes?tag=home`)).json(), [note]);
  assert.deepEqual(await (await fetch(`${base}/notes?tag=work`)).json(), []);

  assert.equal((await fetch(`${base}/notes/1`, { method: "DELETE" })).status, 204);
  assert.equal((await fetch(`${base}/notes/1`)).status, 404);
});

test("bad requests are turned away", async () => {
  assert.equal((await post("{}")).status, 400);
  assert.equal((await post("null")).status, 400);
  assert.equal((await post("not json")).status, 400);
  assert.equal((await post(JSON.stringify({ text: "x".repeat(501) }))).status, 400);
  assert.equal((await post(JSON.stringify({ text: "x".repeat(20_000) }))).status, 413);
  assert.equal((await post(JSON.stringify({ text: "hi" }), "text/plain")).status, 415);
  assert.equal((await fetch(`${base}/notes`, { method: "PUT" })).status, 405);
  assert.equal((await fetch(`${base}/nothing`)).status, 404);
});
