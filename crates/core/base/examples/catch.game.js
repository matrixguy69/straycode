let hero, treats, bombs;

game({
  title: "Donut rain",
  help: "Catch the donuts, not the bombs. Arrow keys, or your finger.",
  start() {
    hero = make("hero", W / 2, ground - 8);
    treats = [];
    bombs = [];
  },
  update() {
    // 70 takes two seconds to the ground: time to run away.
    const speed = 30 + KNOBS.speed.value * 10 + time;
    move(hero, 130, "x");
    if (every(0.8)) {
      const picture = KNOBS.cakes.value ? pick(["🍩", "🧁"]) : "🍩";
      treats.push(make(picture, random(10, W - 10), -10, { vy: speed }));
    }
    if (every(1.3)) bombs.push(make("bomb", random(10, W - 10), -10, { vy: speed * 1.2 }));
    fly(treats);
    score += fly(bombs); // a point for each that missed you
    for (const t of treats) {
      if (hit(hero, t)) {
        t.gone = true;
        score += 1;
        good(t, "+1");
      }
    }
    for (const b of bombs) {
      if (hit(hero, b)) {
        b.gone = true;
        boom(b);
        hurt(hero);
      }
    }
  },
  draw() {
    show(treats);
    show(bombs);
    show(hero);
  },
});
