---
id: electron
name: Desktop app with Electron or Tauri
does: a program for Windows made with web pages
words: electron, tauri, desktop, exe
needs: node 22.13
files: forge.config.js, forge.config.ts, tauri.conf.json
---
Electron is the easy way. Tauri makes far smaller apps but needs Rust and C++ build tools (winget ids Rustlang.Rustup, Microsoft.VisualStudio.2022.BuildTools); take it only if asked. The person then runs npm create tauri-app@latest in a terminal, as it asks questions.
Electron, in an empty folder:
create $ npx -y create-electron-app@latest . --template=vite
Know: src/main.js opens windows and may use Node; the page may not. Keep contextIsolation on and nodeIntegration off; give the page single functions through preload.js with contextBridge. Load no outside pages in the window.
start $ npm start
Make the program folder in out:
check $ npm run package
check file forge.config.js
if "require is not defined": that is page code. Use the preload.
if "Cannot find module": run npm install.
if "EPERM" or "EBUSY": the app still runs. Stop it first.
if "Electron failed to install": the download broke; delete node_modules and run npm install.
if "link.exe` not found": Tauri lacks the C++ build tools.
person: Try the app. Unsigned programs make Windows warn; signing usually costs money.
