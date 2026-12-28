import { createServer } from "node:http";

const MAX_BODY = 10_000;

class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request) {
  // Also keeps other web pages in your browser from writing here.
  if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    throw new Problem(415, "Send JSON with the header Content-Type: application/json");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Problem(413, "That is too long");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new Problem(400, "That is not valid JSON");
  }
}

function newNote(body) {
  const { text, tag = "" } = body ?? {};
  if (typeof text !== "string" || !text.trim()) throw new Problem(400, "text is needed");
  if (text.length > 500) throw new Problem(400, "text may be 500 characters long");
  if (typeof tag !== "string" || tag.length > 30) {
    throw new Problem(400, "tag may be 30 characters long");
  }
  return { text: text.trim(), tag: tag.trim() };
}

/** A server with its own notes. They live in memory and are gone when it stops. */
export function createApp() {
  const notes = new Map();
  let lastId = 0;

  const find = (id) => {
    const note = notes.get(Number(id));
    if (!note) throw new Problem(404, "There is no such note");
    return note;
  };

  // Method, path and what to do. Each returns a status and, if any, a body.
  const routes = [
    ["GET", /^\/health$/, () => [200, { ok: true }]],
    [
      "GET",
      /^\/notes$/,
      ({ url }) => {
        const tag = url.searchParams.get("tag");
        const all = [...notes.values()];
        return [200, tag === null ? all : all.filter((n) => n.tag === tag)];
      },
    ],
    [
      "POST",
      /^\/notes$/,
      async ({ request }) => {
        const note = { id: lastId + 1, ...newNote(await readJson(request)) };
        notes.set((lastId = note.id), note);
        return [201, note];
      },
    ],
    ["GET", /^\/notes\/(\d+)$/, ({ id }) => [200, find(id)]],
    [
      "DELETE",
      /^\/notes\/(\d+)$/,
      ({ id }) => {
        notes.delete(find(id).id);
        return [204];
      },
    ],
  ];

  async function handle(request) {
    // A foreign website can point its own name at this PC; turn that away.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.host ?? "")) {
      throw new Problem(403, "Ask for localhost");
    }
    const url = URL.parse(request.url, "http://localhost");
    if (!url) throw new Problem(400, "That is not an address");
    let knownPath = false;
    for (const [method, pattern, run] of routes) {
      const match = pattern.exec(url.pathname);
      if (!match) continue;
      knownPath = true;
      if (method === request.method) return run({ request, url, id: match[1] });
    }
    throw knownPath ? new Problem(405, "Not allowed here") : new Problem(404, "Nothing here");
  }

  return createServer(async (request, response) => {
    let status;
    let body;
    try {
      [status, body] = await handle(request);
    } catch (error) {
      if (!(error instanceof Problem)) console.error(error);
      status = error.status ?? 500;
      body = { error: error instanceof Problem ? error.message : "Something went wrong" };
    }
    if (body === undefined) return response.writeHead(status).end();
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(body));
  });
}
