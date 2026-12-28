// The page reads fine without this file; it adds the theme button and the filters.
const root = document.documentElement;
const theme = document.querySelector("#theme");
const system = matchMedia("(prefers-color-scheme: light)");

// Storage can be blocked; the button then still works until the page is closed.
let saved = null;
try {
  saved = localStorage.getItem("theme");
} catch {}

function paint() {
  const light = saved ? saved === "light" : system.matches;
  root.dataset.theme = light ? "light" : "dark";
  theme.textContent = light ? "Dark" : "Light";
  theme.setAttribute("aria-label", `Switch to the ${light ? "dark" : "light"} look`);
}

theme.addEventListener("click", () => {
  saved = root.dataset.theme === "light" ? "dark" : "light";
  try {
    localStorage.setItem("theme", saved);
  } catch {}
  paint();
});
system.addEventListener("change", paint);
theme.hidden = false;
paint();

// One button for each tag the projects have.
const filters = document.querySelector(".filters");
const projects = [...document.querySelectorAll("article")];
const tags = new Set(projects.flatMap((p) => p.dataset.tags.split(" ")));

for (const tag of ["all", ...tags]) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = tag;
  button.setAttribute("aria-pressed", String(tag === "all"));
  button.addEventListener("click", () => {
    for (const other of filters.children) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    for (const p of projects) p.hidden = tag !== "all" && !p.dataset.tags.split(" ").includes(tag);
  });
  filters.append(button);
}
filters.hidden = false;
