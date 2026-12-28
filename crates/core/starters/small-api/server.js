import { createApp } from "./app.js";

const port = Number(process.env.PORT) || 3000;

// Only this PC can reach it. Think about who may do what before changing that.
createApp().listen(port, "127.0.0.1", () => {
  console.log(`Listening on http://localhost:${port}/notes. Ctrl+C ends it.`);
});
