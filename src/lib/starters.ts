export interface Starter {
  /** Also the name of its folder in crates/core/starters. */
  id: string;
  title: string;
  about: string;
  group: "Games" | "Pages" | "School" | "Bots";
  /** What to say first, once it was played with. */
  ideas: string[];
}

export const STARTERS: Starter[] = [
  {
    id: "snake",
    title: "Snake",
    about: "The classic. Make it faster, stranger or in space.",
    group: "Games",
    ideas: ["Put it in space, with stars and planets", "Let it go through the walls", "Add sound"],
  },
  {
    id: "pet-cat",
    title: "Pet cat",
    about: "It gets hungry when you forget it.",
    group: "Games",
    ideas: ["Give it a hat", "Add a mouse it can catch", "Make it a black cat"],
  },
  {
    id: "school-quiz",
    title: "School quiz",
    about: "Your notes ask you questions",
    group: "School",
    ideas: ["Add a timer", "Let me type the answer", "Ask the wrong ones again"],
  },
  {
    id: "about-me",
    title: "About me",
    about: "A page of your own",
    group: "Pages",
    ideas: ["Ask me five questions and write my page", "Make it dark", "Add a photo wall"],
  },
  {
    id: "chat-bot",
    title: "Chat bot",
    about: "Try it here, then put it in Discord",
    group: "Bots",
    ideas: ["Add a command for quotes", "Let it play rock, paper, scissors", "Give it a name"],
  },
  {
    id: "habit-tracker",
    title: "Habit tracker",
    about: "See your week",
    group: "Pages",
    ideas: ["Show my streak", "Add a view of the month", "Let a cat be proud of me"],
  },
];

export const GROUPS = ["All", "Games", "Pages", "School", "Bots"] as const;
