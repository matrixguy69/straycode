// Runs the same bot in Discord. It needs Node 22 or newer, and no packages.
//
//   node bot.js
//
// The token is read from the file ".env" and goes nowhere but to Discord.
import { existsSync, readFileSync } from "node:fs";
import { answer } from "./answers.js";

const file = existsSync(".env") ? readFileSync(".env", "utf8") : "";
const token = process.env.DISCORD_TOKEN ?? /^DISCORD_TOKEN=(.+)$/m.exec(file)?.[1]?.trim();
if (!token) {
  console.error("No token yet. See README.md for how to get one.");
  process.exit(1);
}

const API = "https://discord.com/api/v10";
// To be told about messages in servers, and to read what they say.
const INTENTS = (1 << 9) | (1 << 15);

async function say(channel, content) {
  const reply = await fetch(`${API}/channels/${channel}/messages`, {
    method: "POST",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    // Nobody can make the bot ring for everyone.
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
  if (!reply.ok) console.error(`Discord did not take the answer: ${reply.status}`);
}

function connect() {
  const socket = new WebSocket("wss://gateway.discord.gg/?v=10&encoding=json");
  let beat;
  let last = null;
  const send = (op, d) => socket.send(JSON.stringify({ op, d }));

  socket.addEventListener("message", (event) => {
    const { op, t, s, d } = JSON.parse(event.data);
    if (s !== null) last = s;
    if (op === 10) {
      beat = setInterval(() => send(1, last), d.heartbeat_interval);
      send(2, {
        token,
        intents: INTENTS,
        properties: { os: "windows", browser: "my-bot", device: "my-bot" },
      });
    }
    if (op === 7 || op === 9) socket.close();
    if (t === "READY") console.log(`${d.user.username} is in Discord. Ctrl+C ends it.`);
    if (t === "MESSAGE_CREATE" && !d.author.bot) {
      const reply = answer(d.content);
      if (reply) void say(d.channel_id, reply);
    }
  });

  socket.addEventListener("close", (event) => {
    clearInterval(beat);
    // These mean that trying again does not help.
    if (event.code === 4004) return console.error("Discord does not accept this token.");
    if (event.code === 4014)
      return console.error("Switch on MESSAGE CONTENT INTENT for the bot, see README.md.");
    setTimeout(connect, 5000);
  });
}

connect();
