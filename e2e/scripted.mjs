// A stand-in for Ollama that says what a test wrote down for it, so the answers
// are the same every time and nothing has to be downloaded.
import http from "node:http";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const line = (res, message, rest = {}) =>
  res.write(
    `${JSON.stringify({ message: { role: "assistant", ...message }, done: false, ...rest })}\n`,
  );
export const end = (res) =>
  res.end(
    `${JSON.stringify({ message: { role: "assistant", content: "" }, done: true, done_reason: "stop", prompt_eval_count: 1200, eval_count: 40, eval_duration: 2e9 })}\n`,
  );
export const say =
  (text, pause = 15) =>
  async (res) => {
    for (const word of text.split(/(?<= )/)) {
      line(res, { content: word });
      await sleep(pause);
    }
    end(res);
  };
export const call =
  (name, args, { text = "", thinking = "" } = {}) =>
  async (res) => {
    for (const word of thinking.split(/(?<= )/).filter(Boolean)) {
      line(res, { content: "", thinking: word });
      await sleep(15);
    }
    if (text) line(res, { content: text });
    line(res, { content: "", tool_calls: [{ function: { name, arguments: args } }] });
    end(res);
  };

/** Each suite uses its own port, so they can run at the same time. */
export function scripted(port, others = []) {
  const script = [];
  const asked = [];
  let server;
  const on = () =>
    new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (d) => {
          body += d;
        });
        req.on("end", () => {
          if (req.url === "/api/tags")
            return res.end(
              JSON.stringify({ models: [{ name: "scripted:1b", size: 1e9 }, ...others] }),
            );
          if (req.url === "/api/show")
            return res.end(
              JSON.stringify({
                capabilities: ["completion", "tools", ...(model.seeing ? ["vision"] : [])],
                model_info: { "x.context_length": 32768 },
              }),
            );
          if (req.url === "/api/ps")
            return res.end(
              JSON.stringify({ models: [{ name: "scripted:1b", size: 2e9, size_vram: 1.5e9 }] }),
            );
          if (req.url !== "/api/chat") return res.end("{}");
          asked.push(JSON.parse(body));
          const next = script.shift();
          if (!next) {
            res.statusCode = 500;
            return res.end('{"error":"the script is over"}');
          }
          void next(res);
        });
      });
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  const off = () =>
    new Promise((r) => {
      server.close(r);
      server.closeAllConnections();
    });
  const lastTold = () => asked.at(-1).messages.at(-1).content;

  const model = { script, asked, on, off, lastTold, seeing: false };
  return model;
}
