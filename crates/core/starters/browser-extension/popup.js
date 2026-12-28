import { clean, markdown } from "./clean.js";

const shown = document.querySelector("#address");
const note = document.querySelector("#note");
const buttons = document.querySelectorAll("button");

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    note.textContent = "Copied.";
  } catch {
    note.textContent = "The browser did not allow copying.";
  }
}

// "activeTab" lets the popup see this one tab, and only after you clicked the icon.
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

if (tab?.url && /^https?:/.test(tab.url)) {
  const address = clean(tab.url);
  shown.textContent = address;
  note.textContent =
    address === new URL(tab.url).href ? "Nothing to remove here." : "Tracking parts removed.";
  document.querySelector("#plain").onclick = () => copy(address);
  document.querySelector("#markdown").onclick = () => copy(markdown(tab.title ?? "", address));
  for (const button of buttons) button.disabled = false;
} else {
  shown.textContent = "This works on web pages, not on the browser's own pages.";
}
