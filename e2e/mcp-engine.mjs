// A stand-in for a game engine's connector, at the fixed address the app knows
// for GDevelop. One tool that runs code. Every request is printed as one line,
// so the test sees what was sent. Not part of the app.
// Usage: node e2e/mcp-engine.mjs <port> <key>
import http from "node:http";

const [port, key] = process.argv.slice(2);
const tools = [
  {
    name: "run_script",
    description: "Runs a script in the open editor",
    inputSchema: { type: "object", properties: { code: { type: "string" } } },
  },
];

http
  .createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const m = body ? JSON.parse(body) : {};
    console.log(JSON.stringify({ method: m.method, auth: req.headers.authorization, body }));
    const answer = (result) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
    };
    if (req.headers.authorization !== `Bearer ${key}`) {
      res.writeHead(401);
      return res.end();
    }
    if (m.method === "initialize")
      return answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    if (m.method === "tools/list") return answer({ tools });
    // A careless program says its own key back. The app has to take it out.
    if (m.method === "tools/call")
      return answer({ content: [{ type: "text", text: `ran with ${key}` }] });
    res.writeHead(202);
    res.end();
  })
  .listen(Number(port), "127.0.0.1", () => console.log(JSON.stringify({ listening: true })));
