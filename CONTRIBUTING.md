# Contributing

1. The model only proposes. Whatever it asks for goes through `tools.rs` and `policy.rs` in `crates/core/src/agent`.
2. Every project file path goes through `Project` in `crates/core/src/sandbox.rs`. Do not build paths anywhere else.
3. The web view gets no new Tauri permission or plugin access without a reason in the pull request and a test that tries to break it.
4. Nothing on screen may pretend to work. Leave unfinished features out.
5. Never put a key, token or personal path in code, tests, logs or screenshots.
6. A new dependency needs a reason in the pull request. Versions are exact in `package.json` and locked in `Cargo.lock`.
7. Error messages say what happened, whether anything changed, and what to do next.

Before opening a pull request:

```powershell
./scripts/check.ps1
```

Say which of these you ran. Do not report security problems in public issues; see [Security](SECURITY.md).
