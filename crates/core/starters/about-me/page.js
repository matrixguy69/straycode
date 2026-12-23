const answers = [
  "Hello! Nice that you are here.",
  "Hi again!",
  "The cat says hello too.",
  "You really like this button.",
];
let clicks = 0;

document.querySelector("#hello").addEventListener("click", () => {
  document.querySelector("#reply").textContent = answers[Math.min(clicks, answers.length - 1)];
  clicks += 1;
});
