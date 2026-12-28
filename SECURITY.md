# Security

Straycode is in early development. Only the newest release gets fixes.

**Reporting a problem:** do not open a public issue. Use **Report a vulnerability** on the Security tab of this repository; only the maintainers see it.

Please include what an attacker could do, the steps to show it, and the version. We aim to answer within 3 days and to agree a disclosure date with you, normally within 90 days. We will not take action against research done in good faith.

What protects you is in the code: paths in `crates/core/src/sandbox.rs`, what the agent may do in `crates/core/src/agent/policy.rs`, the preview in `crates/core/src/preview.rs`, each with tests that try to break it. No system is unhackable.

## Up to version 0.3.0

Both are fixed in 0.4.0, so update.

- What was typed into fields, keys included, was also kept in plain text in the app's browser folder on your PC. 0.4.0 switches that off and deletes what was kept. If others use your Windows account, make new keys.
- A project with hidden instructions could make the agent read files outside the project through certain Git commands. <!-- check at release -->
