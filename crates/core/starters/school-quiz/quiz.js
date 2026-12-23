const example = `What do plants take in from the air? = Carbon dioxide
What is the capital of Japan? = Tokyo
How many sides has a hexagon? = Six
Who wrote Romeo and Juliet? = William Shakespeare
What is H2O? = Water`;

const $ = (name) => document.querySelector(name);
const notes = $("#notes");
notes.value = localStorage.getItem("notes") ?? example;

let questions = [];
let at = 0;
let wrong = [];

const shuffle = (list) =>
  list
    .map((item) => [Math.random(), item])
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);

function show(name) {
  for (const part of ["start", "round", "end"]) $(`#${part}`).hidden = part !== name;
}

/** Each line is "question = answer". Other lines are left out. */
function read(text) {
  return text.split("\n").flatMap((line) => {
    const cut = line.lastIndexOf("=");
    const question = line.slice(0, cut).trim();
    const answer = line.slice(cut + 1).trim();
    return cut > 0 && question && answer ? [{ question, answer }] : [];
  });
}

function start() {
  const all = read(notes.value);
  const answers = new Set(all.map((q) => q.answer));
  if (answers.size < 2) {
    $("#problem").textContent = "Write at least two questions with different answers.";
    return;
  }
  $("#problem").textContent = "";
  localStorage.setItem("notes", notes.value);
  questions = shuffle(all);
  at = 0;
  wrong = [];
  show("round");
  ask();
}

function ask() {
  const { question, answer } = questions[at];
  $("#count").textContent = `Question ${at + 1} of ${questions.length}`;
  $("#bar i").style.width = `${(at / questions.length) * 100}%`;
  $("#question").textContent = question;
  $("#next").hidden = true;
  // The wrong answers are the right ones of other questions.
  const others = shuffle([...new Set(questions.map((q) => q.answer))].filter((a) => a !== answer));
  const choices = shuffle([answer, ...others.slice(0, 3)]);
  $("#answers").replaceChildren(
    ...choices.map((choice) => {
      const button = document.createElement("button");
      button.textContent = choice;
      button.addEventListener("click", () => check(button, choice));
      return button;
    }),
  );
}

function check(button, choice) {
  const { answer } = questions[at];
  for (const other of $("#answers").children) {
    other.disabled = true;
    if (other.textContent === answer) other.className = "good";
  }
  if (choice !== answer) {
    button.className = "bad";
    wrong.push(questions[at]);
  }
  $("#next").hidden = false;
  $("#next").focus();
}

function next() {
  at += 1;
  if (at < questions.length) return ask();
  $("#result").textContent = `${questions.length - wrong.length} of ${questions.length} right`;
  $("#wrong").replaceChildren(
    ...wrong.map((q) => {
      const item = document.createElement("li");
      item.textContent = `${q.question} ${q.answer}`;
      return item;
    }),
  );
  show("end");
}

$("#go").addEventListener("click", start);
$("#next").addEventListener("click", next);
$("#again").addEventListener("click", start);
$("#change").addEventListener("click", () => show("start"));
