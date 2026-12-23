export interface Starter {
  /** Also the name of its folder in crates/core/starters. */
  id: string;
  title: string;
  about: string;
  group: "Games" | "Pages" | "School" | "Bots";
  /** What to say first, once it was played with. */
  ideas: string[];
}

/** The best first: these are what people see when they open the app. */
export const STARTERS: Starter[] = [
  {
    id: "rooftop-cat",
    title: "Rooftop cat",
    about: "Jump from roof to roof",
    group: "Games",
    ideas: [
      "Add levels: a beach, a snowy town",
      "Show a table of the best runs",
      "Let two players race with two keys",
    ],
  },
  {
    id: "night-drive",
    title: "Night drive",
    about: "Dodge cars, catch stars",
    group: "Games",
    ideas: [
      "Add a boss truck after 500 points",
      "Add ramps to jump over cars",
      "Let me unlock new cars with stars",
    ],
  },
  {
    id: "taco-shop",
    title: "Taco shop",
    about: "Serve guests, earn money",
    group: "Games",
    ideas: [
      "Add a grumpy guest who wants everything",
      "Let me hire a helper",
      "Let me decorate the shop",
    ],
  },
  {
    id: "snake",
    title: "Snake",
    about: "Eat, grow, don't crash",
    group: "Games",
    ideas: [
      "Add a second snake for a friend",
      "Show a table of the best scores",
      "Make levels with walls to go around",
    ],
  },
  {
    id: "pet-cat",
    title: "Pet cat",
    about: "Feed it, play with it",
    group: "Games",
    ideas: ["Give it a friend to play with", "Let me buy furniture with hearts", "Teach it tricks"],
  },
  {
    id: "flag-quiz",
    title: "Flag quiz",
    about: "Do you know all 24?",
    group: "School",
    ideas: ["Add twenty more flags", "Ask for capitals too", "Let two players take turns"],
  },
  {
    id: "school-quiz",
    title: "School quiz",
    about: "Quiz yourself on anything",
    group: "School",
    ideas: [
      "Make questions from my notes",
      "Show how I get better every day",
      "Let me play against a friend",
    ],
  },
  {
    id: "about-me",
    title: "About me",
    about: "A page of your own",
    group: "Pages",
    ideas: [
      "Ask me five questions and write my page",
      "Add a photo wall",
      "Add a guess-the-fact game about me",
    ],
  },
  {
    id: "habit-tracker",
    title: "Habit tracker",
    about: "Tick a day, grow a plant",
    group: "Pages",
    ideas: [
      "Show the whole month",
      "Give me a badge for ten days in a row",
      "Let me choose a picture for each habit",
    ],
  },
  {
    id: "chat-bot",
    title: "Chat bot",
    about: "For your Discord",
    group: "Bots",
    ideas: ["Add a command for quotes", "Let it play rock, paper, scissors", "Give it a name"],
  },
];

export const GROUPS = ["All", "Games", "Pages", "School", "Bots"] as const;
