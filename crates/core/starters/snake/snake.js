// Try changing these.
const SIZE = 20; // squares on each side
const START_SPEED = 7; // steps in a second
const FASTER = 0.18; // added with every apple

const canvas = document.querySelector("#board");
const ctx = canvas.getContext("2d");
const square = canvas.width / SIZE;
const card = document.querySelector("#card");

let snake = [];
let apple = { x: 0, y: 0 };
let direction = { x: 1, y: 0 };
let turns = []; // keys pressed since the last step
let speed = START_SPEED;
let score = 0;
let timer;

const best = () => Number(localStorage.getItem("best") ?? 0);
const isOn = (part, x, y) => part.x === x && part.y === y;

function newApple() {
  do {
    apple = {
      x: Math.floor(Math.random() * SIZE),
      y: Math.floor(Math.random() * SIZE),
    };
  } while (snake.some((part) => isOn(part, apple.x, apple.y)));
}

function start() {
  const y = Math.floor(SIZE / 2);
  snake = [5, 4, 3].map((x) => ({ x, y }));
  direction = { x: 1, y: 0 };
  turns = [];
  speed = START_SPEED;
  score = 0;
  newApple();
  card.hidden = true;
  show();
  clearTimeout(timer);
  timer = setTimeout(step, 400);
}

function step() {
  direction = turns.shift() ?? direction;
  const head = { x: snake[0].x + direction.x, y: snake[0].y + direction.y };
  const eats = isOn(head, apple.x, apple.y);
  // The tail moves away, unless the snake grows.
  const body = eats ? snake : snake.slice(0, -1);
  const outside = head.x < 0 || head.y < 0 || head.x >= SIZE || head.y >= SIZE;
  if (outside || body.some((part) => isOn(part, head.x, head.y))) return end();
  snake = [head, ...body];
  if (eats) {
    score += 10;
    speed += FASTER;
    newApple();
  }
  show();
  timer = setTimeout(step, 1000 / speed);
}

function end() {
  if (score > best()) localStorage.setItem("best", score);
  document.querySelector("#message").textContent = `${score} points`;
  document.querySelector("#play").textContent = "Play again";
  card.hidden = false;
  show();
}

function show() {
  document.querySelector("#score").textContent = score;
  document.querySelector("#best").textContent = Math.max(best(), score);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f0817c";
  fill(apple.x, apple.y, 3);
  snake.forEach((part, i) => {
    ctx.fillStyle = i === 0 ? "#a5f0b5" : "#6fd18a";
    fill(part.x, part.y, 1);
  });
}

function fill(x, y, gap) {
  ctx.fillRect(x * square + gap, y * square + gap, square - 2 * gap, square - 2 * gap);
}

function turn(x, y) {
  const last = turns.at(-1) ?? direction;
  // It can't turn around on the spot.
  if (last.x === -x || last.y === -y) return;
  if (turns.length < 3) turns.push({ x, y });
}

const keys = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  w: [0, -1],
  s: [0, 1],
  a: [-1, 0],
  d: [1, 0],
};

addEventListener("keydown", (event) => {
  if (!card.hidden && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    return start();
  }
  const to = keys[event.key];
  if (!to) return;
  event.preventDefault();
  turn(...to);
});

let finger = null;
canvas.addEventListener("pointerdown", (event) => {
  finger = { x: event.clientX, y: event.clientY };
});
canvas.addEventListener("pointermove", (event) => {
  if (!finger) return;
  const x = event.clientX - finger.x;
  const y = event.clientY - finger.y;
  if (Math.max(Math.abs(x), Math.abs(y)) < 24) return;
  if (Math.abs(x) > Math.abs(y)) turn(Math.sign(x), 0);
  else turn(0, Math.sign(y));
  finger = { x: event.clientX, y: event.clientY };
});
addEventListener("pointerup", () => {
  finger = null;
});

document.querySelector("#play").addEventListener("click", start);

// Something to look at before the first game.
snake = [9, 8, 7, 7, 7, 6, 5].map((x, i) => ({ x, y: [8, 8, 8, 9, 10, 10, 10][i] }));
apple = { x: 13, y: 8 };
show();
