function draw() {
  $("#all").innerHTML = "";
  for (const [picture, dish] of KNOBS.dishes.value) {
    const card = document.createElement("div");
    card.className = "card";
    card.textContent = picture + " " + dish;
    $("#all").append(card);
  }
}

$("#choose").addEventListener("click", () => {
  const [picture, dish] = pick(KNOBS.dishes.value);
  $("#picture").textContent = picture;
  $("#dish").textContent = dish + "!";
  party();
});
window.addEventListener("knob", draw);
draw();
