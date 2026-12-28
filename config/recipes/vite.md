---
id: vite
name: Website or web app with Vite
does: a site or web app with React or TypeScript, built for the web
words: vite, react, typescript, tailwind, spa, webapp, frontend, vue, svelte, npm
needs: node 20.19
files: vite.config.js, vite.config.ts, vite.config.mjs
---
A page or small game needs none of this: plain index.html is better. Use Vite for React, TypeScript or many parts.
New, in an empty folder:
create $ npm create vite@latest . -- --template react-ts --no-interactive
create $ npm install
Other templates: vanilla-ts, vue-ts, svelte-ts. If the folder is not empty, write package.json, vite.config.ts, index.html and src/main.tsx yourself, then npm install.
Work on it (start_program, it keeps running):
start $ npm run dev
The page is at the address it prints, usually http://localhost:5173.
Finished files for a web host go to dist:
check $ npm run build
check file dist/index.html
Know: index.html is at the top, not in public. Pictures in public are named /cat.png. For a page in a subfolder set base: "./" in vite.config. Import only what package.json names.
if "ERR_MODULE_NOT_FOUND": run npm install; if it stays, the package is missing in package.json.
if "Failed to resolve import": the path or its capitals are wrong, or the package is not installed.
if "is not assignable to type": fix the type it names; do not switch off strict.
if "EADDRINUSE": it runs already. Use check_programs.
person: Putting it online needs their own account at a host.
