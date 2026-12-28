---
id: extension
name: Browser extension
does: an extension for Chrome or Edge
words: extension, addon, manifest, chrome
needs:
files: manifest.json
---
Straycode has the starter "browser-extension" (tell the user). No build step needed.
manifest.json: { "manifest_version": 3, "name": "...", "version": "1.0", "description": "...", "action": { "default_popup": "popup.html" } }
Scripts in popup.html must be files (<script src="popup.js">): inline script is blocked. To change pages: "content_scripts": [{ "matches": ["https://example.com/*"], "js": ["content.js"] }]. To keep data: "permissions": ["storage"] and chrome.storage.local. Background work: "background": { "service_worker": "bg.js" }, which sleeps, so keep nothing in variables. Ask for as few permissions and sites as possible; load no code from the internet.
check $ node --check popup.js
check file manifest.json
if "Refused to execute inline script": move the code into popup.js.
if "Manifest file is missing or unreadable": choose the folder that holds manifest.json.
if "Cannot read properties of undefined": the permission for that chrome. part is missing.
if "Could not load icon": remove the icon entry or add the file.
person: Open chrome://extensions or edge://extensions, switch on Developer mode, click Load unpacked, choose this folder. After changes press reload there. Publishing in a store is their own step and may cost a fee.
