const bill = document.querySelector("#bill");
const tip = document.querySelector("#tip");
const people = document.querySelector("#people");
const result = document.querySelector("#result");

function perPerson(billAmount, tipPercent, peopleCount) {
  const total = billAmount + billAmount * (tipPercent / 100);
  return total / peopleCount;
}

function update() {
  const amount = perPerson(Number(bill.value), Number(tip.value), Number(people.value));
  result.textContent = amount.toFixed(2);
}

for (const input of [bill, tip, people]) {
  input.addEventListener("input", update);
}

update();
