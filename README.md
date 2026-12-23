<p align="center">
  <img src=".github/images/banner.svg" alt="Straycode: a small orange street cat sits on the name, on a roof at night" width="100%">
</p>

<h3 align="center">Open it and you are playing. Change it, and it's yours.</h3>

<p align="center">Small games and pages for people who can't code. Free, on your PC, no account.</p>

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
  <img src=".github/images/street.png" alt="The first screen: a pixel street at night with an arcade for games, a shop for pages, and your own house whose windows light up with what you made" width="100%">
  <br>
  <sub>Your street. Everything you make lights a window in your house.</sub>
</p>

## How it works

<table>
<tr><td width="30%"><b>1. Play</b></td><td>Walk into the arcade and play. No account, no key, no internet, nothing to set up.</td></tr>
<tr><td><b>2. Turn the knobs</b></td><td>Speed, colours, who you are, how high you jump. The game changes while it runs. This needs no AI at all, so it works for everybody, at any age, on any PC.</td></tr>
<tr><td><b>3. Say what you want</b></td><td>"A snake game where the snake is a cat." The cat builds it in front of you, opens it and checks it before it says "ready".</td></tr>
<tr><td><b>4. Show a friend</b></td><td>Save it as one file that opens on any PC, film a short clip, or follow four steps to a link that works on phones.</td></tr>
</table>

<p align="center">
  <img src=".github/images/play.png" alt="A game in the middle, knobs for speed, colours and the hero beside it, and other games as cartridges on a shelf below" width="100%">
  <br>
  <sub>A game, its knobs, and the shelf with the next ones.</sub>
</p>

<p align="center">
  <img src=".github/images/ready.png" alt="Your game is ready: the cat is happy, and there is one button, Play" width="49%">
  <img src=".github/images/send.png" alt="Send to a friend: a file, a short clip, or a page for phones" width="49%">
</p>

<sub>All pictures show the real app. In the picture of the finished game a scripted test model wrote the game, so that the picture is the same every time. What free models make varies.</sub>

## Good to know before you start

- **Playing and turning knobs is for everybody.** Making something new by asking needs an AI, and the app asks you once how the cat should think.
- **The free online AIs are for people aged 18 or older.** That is the rule of the companies behind them.
- **AI on your own PC has no such rule**, but needs a strong PC. With 8 GB of memory and no graphics card it is too slow or too small to make whole games. The app tells you what yours can do.
- **Free models make mistakes.** After two repairs that did not help, the cat stops and offers the last version that worked.

## You can code?

Settings, "I can code", brings out the rest: every file, a real terminal, Git, a side panel with changes to review, Plan and Auto modes, tasks side by side in their own copies, 70 connectors (MCP), skills, about sixty model services with your own account, [Ollama](https://ollama.com), and one command of yours that has to pass before anything counts as done.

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
