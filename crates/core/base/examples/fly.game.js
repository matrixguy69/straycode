let hero, walls, stars;

game({
  title: "Bird trip",
  help: "Space, or tap, to flap. Fly through the gaps.",
  start() {
    hero = make("hero", W * 0.3, ground * 0.45);
    walls = [];
    stars = [];
  },
  tap() {
    // Every tap is a flap, as often as you like.
    hero.vy = -150;
    play("jump");
  },
  update() {
    const speed = 45 + KNOBS.speed.value * 7;
    scroll(speed);
    if (fall(hero)) gameOver("Down again.");
    hero.y = Math.max(8, hero.y);
    const passed = gates(walls, hero, { speed, gap: 36 + KNOBS.gap.value * 4, colour: KNOBS.colour.value });
    if (passed) {
      score += passed;
      good(hero, "+1");
    }
    for (const w of walls) if (hit(hero, w)) gameOver("That was a wall.");
    if (every(4)) stars.push(make("star", W + 10, random(20, ground - 20), { vx: -speed * 1.3 }));
    fly(stars);
    for (const s of stars) {
      if (hit(hero, s)) {
        s.gone = true;
        score += 3;
        good(s, "+3");
      }
    }
  },
  draw() {
    show(walls);
    show(stars);
    show(hero);
  },
});
