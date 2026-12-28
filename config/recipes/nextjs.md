---
id: nextjs
name: Web app with Next.js
does: a web app with pages and server code in one project
words: nextjs, ssr
needs: node 20.9
files: next.config.js, next.config.mjs, next.config.ts
---
Only if pages need a server or the person asks for Next.js; else Vite or plain HTML is simpler.
New, in an empty folder with a lowercase name:
create $ npx -y create-next-app@latest . --yes --use-npm --disable-git --no-agent-feedback
If it made AGENTS.md, read it: this version may differ from what you know.
Know: pages are app/<path>/page.tsx, server answers app/api/<name>/route.ts with export async function GET(). Components run on the server; useState and onClick need "use client" in the first line. Secrets go in .env.local and never get the NEXT_PUBLIC_ prefix.
start $ npm run dev
The page is at the address it prints, usually http://localhost:3000.
check $ npm run build
check file package.json
if "You're importing a module that depends on": add "use client" to that file.
if "Hydration failed": server and browser drew differently: no Date or Math.random while drawing.
if "Module not found": the path or its capitals are wrong, or npm install is missing.
if "could conflict": the folder is not empty; take an empty one.
person: Putting it online needs their own account at a host; read its free limits and whether business use is allowed.
