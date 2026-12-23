const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** The seven days of this week, Monday first, as "2026-01-05". */
function week() {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return NAMES.map((_, i) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + i);
    const two = (n) => String(n).padStart(2, "0");
    return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  });
}

const saved = localStorage.getItem("habits");
let habits = saved
  ? JSON.parse(saved)
  : ["Drink water", "Go outside", "Read ten pages"].map((name) => ({ name, days: [] }));

const save = () => localStorage.setItem("habits", JSON.stringify(habits));
const today = (new Date().getDay() + 6) % 7;

function show() {
  const days = week();
  const done = days.map((day) => habits.filter((h) => h.days.includes(day)).length);
  const all = done.reduce((sum, n) => sum + n, 0);
  document.querySelector("#sum").textContent = `${all} of ${habits.length * 7} done`;

  document.querySelector("#chart").replaceChildren(
    ...NAMES.map((name, i) => {
      const column = document.createElement("div");
      const bar = document.createElement("i");
      bar.style.height = `${(done[i] / Math.max(1, habits.length)) * 100}%`;
      column.className = i === today ? "today" : "";
      column.append(bar, name);
      return column;
    }),
  );

  document.querySelector("#habits").replaceChildren(
    ...habits.map((habit) => {
      const item = document.createElement("li");
      const title = document.createElement("p");
      const remove = document.createElement("button");
      remove.className = "remove";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => {
        habits = habits.filter((h) => h !== habit);
        save();
        show();
      });
      title.append(habit.name, remove);
      const row = document.createElement("div");
      row.className = "days";
      row.append(
        ...days.map((day, i) => {
          const button = document.createElement("button");
          button.textContent = NAMES[i];
          button.setAttribute("aria-pressed", habit.days.includes(day));
          button.setAttribute("aria-label", `${habit.name}, ${NAMES[i]}`);
          button.addEventListener("click", () => {
            habit.days = habit.days.includes(day)
              ? habit.days.filter((d) => d !== day)
              : [...habit.days, day];
            save();
            show();
          });
          return button;
        }),
      );
      item.append(title, row);
      return item;
    }),
  );
}

document.querySelector("#add").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = document.querySelector("#name");
  const name = input.value.trim();
  if (!name) return;
  habits.push({ name, days: [] });
  input.value = "";
  save();
  show();
});

show();
