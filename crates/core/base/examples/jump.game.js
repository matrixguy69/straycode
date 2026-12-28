let hero, things, bones, jumps;

game({
  title: "Dog run",
  help: "Space, or tap, to jump over everything.",
  start() {
    hero = make("hero", W * 0.25, ground - 8);
    things = [];
    bones = [];
    jumps = 0;
  },
  tap() {
    if (jumps >= (KNOBS.twice.value ? 2 : 1)) return;
    jumps += 1;
    hero.vy = -150 - KNOBS.jump.value * 14;
    play("jump");
  },
  update() {
    const speed = 60 + KNOBS.speed.value * 12 + time;
    scroll(speed);
    if (fall(hero)) jumps = 0;
    if (every(1.6)) things.push(make(pick(["crate", "spike"]), W + 10, ground - 8, { vx: -speed }));
    if (every(2.3)) bones.push(make("🦴", W + 10, ground - random(25, 45), { vx: -speed }));
    score += fly(things);
    fly(bones);
    for (const t of things) if (hit(hero, t)) gameOver("That was in the way.");
    for (const b of bones) {
      if (hit(hero, b)) {
        b.gone = true;
        score += 5;
        good(b, "+5");
      }
    }
  },
  draw() {
    show(things);
    show(bones);
    show(hero);
  },
});
