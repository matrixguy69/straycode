// What the bot can do. Add your own command here: a name and an answer.
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const commands = {
  help: () =>
    `I know: ${Object.keys(commands)
      .map((name) => `!${name}`)
      .join(", ")}`,
  joke: () =>
    pick([
      "Why did the cat sit on the PC? To keep an eye on the mouse.",
      "I told my computer a joke. It needed a moment to process it.",
      "What do you call a snake that builds things? A boa constructor.",
    ]),
  dice: () => `You rolled a ${1 + Math.floor(Math.random() * 6)}`,
  coin: () => pick(["Heads", "Tails"]),
  choose: (words) =>
    words.length > 1 ? `I take ${pick(words)}` : "Give me some choices, like !choose pizza pasta",
};

/** The answer to a message, or null when it is not meant for the bot. */
export function answer(text) {
  const [first, ...words] = text.trim().split(/\s+/);
  if (!first.startsWith("!")) return null;
  const name = first.slice(1).toLowerCase();
  if (!Object.hasOwn(commands, name)) return "I don't know that one. Try !help";
  return commands[name](words);
}
