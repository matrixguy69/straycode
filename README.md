<p align="center">
  <img src=".github/images/banner.svg" alt="Straycode: a small orange street cat sits on the name, on a roof at night" width="100%">
</p>

<h3 align="center">Open it and you are playing. Change it, and it's yours.</h3>

<p align="center">Small games, pages and tools for people who can't code. A full coding agent for people who can. Free, for Windows.</p>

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
  <img src=".github/images/street.png" alt="The first screen: a pixel street at night with an arcade for games, a shop for tools and your own house, with ideas and games on a shelf below" width="100%">
  <br>
  <sub>Your street. Everything you make lights a window in your house.</sub>
</p>

<p align="center">
  <img src=".github/images/welcome.png" alt="The first question: Hi, how do you want to start? Two pictures, I'm new to this and I can code" width="100%">
  <br>
  <sub>The first time, one question.</sub>
</p>

## How it works

The first time, the app asks once: **I'm new to this** or **I can code**. The switch **Beginner / Coder** at the top changes it any time, and nothing gets lost.

<table>
<tr><td width="30%"><b>1. Play</b></td><td>Take a game, a page or a tool: Rooftop cat, Snake, a grade calculator, flashcards, a stream overlay. No account, no key, no internet.</td></tr>
<tr><td><b>2. Change it by hand</b></td><td>Chill, Normal, Insane, speed, colours, who you are and more. The game changes while it runs. This needs no AI, so it works for everybody, at any age, on any PC.</td></tr>
<tr><td><b>3. Say what you want</b></td><td>"A snake game where the snake is a cat." The cat builds it, opens it and checks it before it says "ready". Every change keeps a picture you can go back to.</td></tr>
<tr><td><b>4. Show a friend</b></td><td>Save it as one file that opens on any PC, film a short clip, or follow four steps to a link that works on phones.</td></tr>
</table>

<p align="center">
  <img src=".github/images/play.png" alt="A game on the left, and beside it the story of how it changed, the controls and the message box" width="100%">
  <br>
  <sub>A game, and beside it everything you can change.</sub>
</p>

<p align="center">
  <img src=".github/images/things.png" alt="My things: a list of what you made on the left, the chosen one large on the right with your best score" width="100%">
  <br>
  <sub>My things: everything you made, with your best scores.</sub>
</p>

<p align="center">
  <img src=".github/images/ready.png" alt="Your game is ready: the cat is happy, and there is one button, Play" width="49%">
  <img src=".github/images/send.png" alt="Send to a friend: a file, a short clip, or a page for phones" width="49%">
</p>

<sub>All pictures show the real app. The finished game in the "ready" picture is one a free model wrote on 28 December 2026. What free models make varies.</sub>

## Good to know before you start

- **Playing and changing by hand is for everybody.** Making something new by asking needs an AI, and the app asks you how the cat should think the first time you need it.
- **The online AIs are for people aged 18 or older.**
- **AI on your own PC has no such rule**, but needs a strong PC. With 8 GB of memory and no graphics card it is too slow or too small to make whole games. The app tells you what yours can do.
- **Free models make mistakes, and free use has a limit.** When it is used up, the app says so and shows the ways on. After two repairs that did not help, the cat stops and offers the last version that worked.
- **What games save is kept** (best scores, ticked days), also after closing the app.

## You can code?

Switch to **Coder**: every file, a real terminal, Git, changes to review, Plan and Auto modes, tasks side by side in their own copies, connectors (MCP) including Roblox Studio, GDevelop, Godot and GameMaker, skills, starters for coders, about sixty model services with your own account, [Ollama](https://ollama.com), and one command of yours that has to pass before anything counts as done.

The agent finds the tools a wish needs on your PC and asks before it installs or connects anything. It checks that what it started still runs, asks for a project's keys in a field the model never sees, and can search the web after one yes.

Not tried with a real engine (Roblox Studio, GDevelop, Godot and the others) and not yet tried: installing programs through the app.

## Get it

1. Download [**Straycode-setup.exe**](https://github.com/matrixguy69/straycode/releases/latest/download/Straycode-setup.exe).
2. Windows says it does not know the publisher, because the installer is **not signed yet**. Compare the file with `SHA256SUMS.txt` on the [release page](https://github.com/matrixguy69/straycode/releases/latest) first if you want to be sure.
3. Play something, or say what you want to make.

> [!NOTE]
> This is an early version, built and tested on Windows 11. Most of its tests use stand-in models, and free models make mistakes. Keep a backup of projects that matter.

## Who sees what you write

| Where the AI runs | What you need | Who sees it |
|---|---|---|
| On your PC, with Ollama | Enough memory for the model | Nobody else |
| Free models at Kilo | No account, no key, 18 or older | Kilo and the companies behind the models, which may learn from it |
| Your account at a service, such as ChatGPT, Claude or OpenCode Zen | An account there, and the age the app says | That service, under its own terms |

Straycode has no server of its own and sends no usage data. Saved keys are encrypted by Windows and go only to the service they belong to.

> [!IMPORTANT]
> Up to version 0.3.0, the Windows part that draws the app (WebView2) also kept what was typed into fields, keys included, **in plain text** on your own PC. From 0.4.0 this is switched off, and what was kept is deleted when the app starts. If others use your Windows account, make new keys at your services.

## How it keeps you safe

- The model only proposes. Rust decides, in [`policy.rs`](crates/core/src/agent/policy.rs), and no text from a model or a file can change those rules.
- Every path goes through one place, [`sandbox.rs`](crates/core/src/sandbox.rs), which does not let the agent's file tools leave your project.
- Administrator rights are refused. Installing, shells and the internet ask every time.
- A project's `.env` keys are kept out of files you save for a friend, commits and what commands print.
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
