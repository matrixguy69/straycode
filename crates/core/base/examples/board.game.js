let body, way, next, food;
const same = (a, b) => a.col === b.col && a.row === b.row;

function newFood() {
  do food = { col: Math.floor(random(0, board.cols)), row: Math.floor(random(0, board.rows)) };
  while (body.some((p) => same(p, food)));
}

game({
  title: "Bunny snake",
  help: "Eat, but not yourself. Arrow keys, or swipe.",
  board: 10,
  start() {
    body = [3, 2, 1].map((col) => ({ col, row: 3 }));
    way = next = { x: 1, y: 0 };
    newFood();
  },
  turn(x, y) {
    if (x !== -way.x || y !== -way.y) next = { x, y };
  },
  update() {
    if (!every(0.5 / KNOBS.speed.value)) return;
    way = next;
    const head = { col: body[0].col + way.x, row: body[0].row + way.y };
    const at = board.at(head.col, head.row);
    if (KNOBS.walls.value && !board.on(at.x, at.y)) return gameOver("That was the wall.");
    head.col = (head.col + board.cols) % board.cols;
    head.row = (head.row + board.rows) % board.rows;
    if (body.some((p) => same(p, head))) return gameOver("That was you.");
    body.unshift(head);
    if (same(head, food)) {
      score += 1;
      good(board.at(head.col, head.row), "+1");
      newFood();
    } else body.pop();
  },
  draw() {
    const at = board.at(food.col, food.row);
    show(make("🥕", at.x, at.y));
    for (const p of body.slice(1)) board.tile(p.col, p.row, KNOBS.colour.value);
    const head = board.at(body[0].col, body[0].row);
    show(make("hero", head.x, head.y));
  },
});
