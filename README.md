<p align="center">
  <img src=".github/images/banner.svg" alt="Straycode: a small orange street cat sits on the name, on a roof at night" width="100%">
</p>

<h3 align="center">The free AI with a street cat, that also builds things.</h3>

<p align="center">Ask it anything, or say what to build. It writes the code, opens the result and checks it, with free models.</p>

<p align="center">
  <a href="https://github.com/matrixguy69/straycode/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/matrixguy69/straycode?style=flat-square&color=f2a65a&labelColor=1d1f31&label=release"></a>
  <img alt="Windows 11" src="https://img.shields.io/badge/Windows-11-f2a65a?style=flat-square&labelColor=1d1f31">
  <img alt="Made with Rust" src="https://img.shields.io/badge/made_with-Rust-f2a65a?style=flat-square&labelColor=1d1f31">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-f2a65a?style=flat-square&labelColor=1d1f31"></a>
</p>

<p align="center">
  <a href="https://github.com/matrixguy69/straycode/releases/latest/download/Straycode-setup.exe"><b>Download for Windows</b></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="CHANGELOG.md">What is new</a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="CONTRIBUTING.md">Help build it</a>
</p>

<p align="center">
  <img src=".github/images/built.png" alt="Straycode: every chat on the left, the finished work with its picture in the middle, and the page of a cat cafe on the right" width="100%">
  <br>
  <sub>The real app. A scripted test model wrote this page, so the picture is the same every time; what free models make varies.</sub>
</p>

## Why this one

<table>
<tr><td width="30%"><b>Just talk to it</b></td><td>Homework, ideas, a text to fix. No folder needed, and such a chat can't reach a single file. It works on files only when you ask for that.</td></tr>
<tr><td><b>It looks at its own work</b></td><td>The app opens the page it made and looks for errors, buttons that do nothing and a layout too wide for a phone. What is wrong goes back to the agent before it may say "ready".</td></tr>
<tr><td><b>Point at it</b></td><td>Click a part of the page in the preview and say what should change. Every version is one click away.</td></tr>
<tr><td><b>You see what it builds</b></td><td>The page appears beside the chat and follows every change, also as on a phone. Servers the agent starts show up there too.</td></tr>
<tr><td><b>Free from the first minute</b></td><td>Start without an account and without a key (18 or older), connect your own account at about sixty services, or stay offline with <a href="https://ollama.com">Ollama</a>.</td></tr>
<tr><td><b>It does not stop at "busy"</b></td><td>When a free model can't answer, Free Auto lets another one go on in the same conversation. It never moves you to a paid model by itself.</td></tr>
<tr><td><b>You choose how much it does alone</b></td><td>Edit automatically, Auto, Ask before edits, or Plan first. Switch while it works. One click undoes a whole run.</td></tr>
<tr><td><b>Done means your check passes</b></td><td>Give it one command, such as your tests. If it fails, the agent goes back to work.</td></tr>
<tr><td><b>Several things at once</b></td><td>Up to three tasks, two chats side by side. A second task in the same project works in its own copy, and you decide what comes in.</td></tr>
<tr><td><b>It knows your tools</b></td><td>70 connectors (MCP), skills, a memory for each project, a real terminal and Git.</td></tr>
<tr><td><b>Small and quick</b></td><td>Rust and Tauri. The installer has under 4 MB and needs no administrator rights.</td></tr>
<tr><td><b>There is a cat</b></td><td>It sits on the message box and tells you when something is done. You may pet it.</td></tr>
</table>

<p align="center">
  <img src=".github/images/home.png" alt="The first screen: one box to write in, below a pixel street at night" width="49%">
  <img src=".github/images/starters.png" alt="Starters: Snake, a pet cat, a school quiz, a page about you, a chat bot and a habit tracker" width="49%">
</p>

## Get it

1. Download [**Straycode-setup.exe**](https://github.com/matrixguy69/straycode/releases/latest/download/Straycode-setup.exe).
2. Windows says it does not know the publisher, because the installer is **not signed yet**. Compare the file with `SHA256SUMS.txt` on the [release page](https://github.com/matrixguy69/straycode/releases/latest) first if you want to be sure.
3. Write what you want, or play a starter and change it by talking.

> [!NOTE]
> This is an early version, built and tested on Windows 11. Most of its tests use stand-in models, and free models make mistakes. Keep a backup of projects that matter.

## Who sees your code

| Where the model runs | What you need | Who sees your code |
|---|---|---|
| On your PC, with Ollama | Enough memory for the model | Nobody else |
| Free models at Kilo | No account, no key, 18 or older | The companies behind the models, which may learn from it |
| Your account at a service | An account there | That service, under its own terms |

Straycode has no server of its own and sends no usage data. Keys are encrypted by Windows and never leave your PC except to the service they belong to.

## How it keeps you safe

- The model only proposes. Rust decides, in [`policy.rs`](crates/core/src/agent/policy.rs), and no text from a model or a file can change those rules.
- Every path goes through one place, [`sandbox.rs`](crates/core/src/sandbox.rs), which does not let the agent's file tools leave your project.
- Administrator rights are refused. Installing, shells and the internet ask every time.
- With protected commands on, a command can't change anything outside your project. It can still read files and use the network.
- Tests try to break each of these. Found a hole? See [Security](SECURITY.md).

## Build it yourself

Needs Node.js 26, Rust (the version in `rust-toolchain.toml` installs itself through rustup) and Microsoft's C++ Build Tools.

```powershell
npm ci
npm run tauri dev      # run while developing
npm run tauri build    # app and installer in target/release
./scripts/check.ps1    # lint, tests, licences and build
```

If the compilers are in a custom place, set them up first in each new window.

## Licence

[MIT](LICENSE). The cat is our own drawing. Names and logos of services belong to their owners; none of them made or checked this app. The licences of everything inside are in the app, under Settings, About.
