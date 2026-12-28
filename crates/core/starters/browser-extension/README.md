# Clean link

A browser extension: click its icon to copy the address of the page without tracking parts, plain or as a Markdown link. It asks for one permission, `activeTab`, and sends nothing anywhere.

## What you need

Chrome, Edge or another Chromium browser. Node.js 22 or newer only for the tests.

## Run it

1. Open `chrome://extensions` (in Edge: `edge://extensions`).
2. Switch on **Developer mode**.
3. Press **Load unpacked** and pick this folder.
4. Open any web page, then click the extension in the toolbar.

After a change, press the round arrow on its card. `npm test` checks the cleaning.

## What to change first

- `clean.js`: which parts are removed
- `popup.html`, `popup.css`, `popup.js`: the little window
- `manifest.json`: its name. Add a permission only when something really needs it
