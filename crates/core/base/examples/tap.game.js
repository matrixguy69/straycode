let animals;

game({
  title: "Hamster garden",
  help: "Click them before they hide. Not the bombs!",
  lives: 3,
  board: () => [KNOBS.size.value, KNOBS.size.value],
  start() {
    animals = [];
  },
  tap(x, y) {
    const square = board.on(x, y);
    const found = square && animals.find((a) => a.col === square.col && a.row === square.row);
    if (!found) return play("click");
    found.gone = true;
    if (found.picture === "bomb") {
      boom(found);
      hurt();
      return;
    }
    score += 1;
    good(found, "+1");
  },
  update() {
    if (every(1.6 / (KNOBS.speed.value * 0.3 + 1))) {
      const [col, row] = [Math.floor(random(0, board.cols)), Math.floor(random(0, board.rows))];
      const free = !animals.some((a) => a.col === col && a.row === row);
      const picture = random(0, 5) < 1 ? "bomb" : "who";
      const at = board.at(col, row);
      if (free) animals.push(make(picture, at.x, at.y, { col, row, size: board.size - 4, until: time + 1.6 }));
    }
    animals = animals.filter((a) => !a.gone && a.until > time);
    note(Math.ceil(KNOBS.seconds.value - time) + " seconds");
    if (time > KNOBS.seconds.value) win("Time is up!");
  },
  draw() {
    show(animals);
  },
});
