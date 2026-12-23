import { answer } from "./answers.js";

const talk = document.querySelector("#talk");
const input = document.querySelector("input");

function add(text, mine) {
  const item = document.createElement("li");
  item.textContent = text;
  if (mine) item.className = "me";
  talk.append(item);
  talk.scrollTop = talk.scrollHeight;
}

document.querySelector("form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = input.value.trim() || "!help";
  input.value = "";
  add(text, true);
  const reply = answer(text) ?? "I only answer to words with a ! in front.";
  setTimeout(() => add(reply, false), 350);
});

add("Hi! Write !joke, !dice or !help.", false);
