// A stand-in for a connector on the internet, with its sign-in (OAuth), for the
// end-to-end tests. Runs on this PC only. Not part of the app.
import http from "node:http";

/** `tools`: how many it offers. `asks`: what it was sent. */
export async function onlineConnector({ tools = 1, signIn = true } = {}) {
  const asks = [];
  let home = "";
  const list = [
    {
      name: "find_page",
      description: "Finds a page by words",
      inputSchema: { type: "object", properties: { words: { type: "string" } } },
    },
    ...Array.from({ length: tools - 1 }, (_, i) => ({
      name: `other_${i}`,
      description: `Does something else, number ${i}. ${"More about it. ".repeat(20)}`,
      inputSchema: { type: "object", properties: {} },
    })),
  ];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const url = new URL(req.url, home);
    const json = (value, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json", "Mcp-Session-Id": "s1" });
      res.end(JSON.stringify(value));
    };
    asks.push({ path: url.pathname, body, auth: req.headers.authorization });
    switch (url.pathname) {
      case "/.well-known/oauth-protected-resource/mcp":
        return json({ resource: `${home}/mcp`, authorization_servers: [home] });
      case "/.well-known/oauth-authorization-server":
        return json({
          issuer: home,
          authorization_endpoint: `${home}/authorize`,
          token_endpoint: `${home}/token`,
          registration_endpoint: `${home}/register`,
          code_challenge_methods_supported: ["S256"],
        });
      case "/register":
        return json({ client_id: "client-1" }, 201);
      case "/authorize": {
        const back = new URL(url.searchParams.get("redirect_uri"));
        back.searchParams.set("code", "code-1");
        back.searchParams.set("state", url.searchParams.get("state"));
        res.writeHead(302, { Location: back.href });
        return res.end();
      }
      case "/token":
        return json({ access_token: "secret-token-1", token_type: "bearer", expires_in: 3600 });
      case "/mcp": {
        if (signIn && req.headers.authorization !== "Bearer secret-token-1") return json({}, 401);
        const m = JSON.parse(body);
        const answer = (result) => json({ jsonrpc: "2.0", id: m.id, result });
        if (m.method === "initialize")
          return answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
        if (m.method === "tools/list") return answer({ tools: list });
        if (m.method === "tools/call")
          return answer({
            content: [{ type: "text", text: `Found the page ${m.params.arguments.words}.` }],
          });
        res.writeHead(202);
        return res.end();
      }
      default:
        return json({}, 404);
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  home = `http://127.0.0.1:${server.address().port}`;
  return { url: `${home}/mcp`, asks, close: () => server.close() };
}
