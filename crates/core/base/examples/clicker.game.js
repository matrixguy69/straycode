let thing, power, helpers, small;

game({
  title: "Cookie stand",
  help: "Click the cookie, then buy help.",
  start() {
    thing = make("what", W / 2, H * 0.45, { size: 48 });
    power = 1;
    helpers = 0;
    small = [];
  },
  tap(x, y) {
    if (!hit(thing, { x, y, w: 10, h: 10 })) return;
    score += power;
    thing.size = 42;
    say("+" + power, x, y - 10);
    play("pop");
    small.push(make("what", x, y, { size: 10, vx: random(-40, 40), vy: 90 }));
  },
  update(dt) {
    if (thing.size < 48) thing.size += 60 * dt;
    if (every(1)) score += helpers;
    fly(small);
    if (score >= KNOBS.goal.value) win("The whole town is full.");
    const cost = KNOBS.price.value;
    menu([
      { text: "Bigger hands", price: cost * 5 * 2 ** (power - 1), tap() { power += 1; } },
      { text: "Hire a cat (" + helpers + ")", price: cost * 8 * (helpers + 1), tap() { helpers += 1; } },
    ]);
  },
  draw() {
    show(small);
    show(thing);
    for (let i = 0; i < helpers; i++) show(make("cat", 14 + (i % 10) * 18, ground - 6));
  },
});
