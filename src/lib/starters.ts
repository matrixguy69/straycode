export interface Starter {
  /** Also the name of its folder in crates/core/starters. */
  id: string;
  title: string;
  about: string;
  group: "Games" | "Tools" | "Stream" | "Pages" | "Code";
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
    group: "Games",
    ideas: ["Add twenty more flags", "Ask for capitals too", "Let two players take turns"],
  },
  {
    id: "school-quiz",
    title: "Quiz maker",
    about: "Quiz yourself on anything",
    group: "Tools",
    ideas: [
      "Make questions from my notes",
      "Show how I get better every day",
      "Let me play against a friend",
    ],
  },
  {
    id: "grade-calculator",
    title: "Grade calculator",
    about: "What you need in the last test",
    group: "Tools",
    ideas: [
      "Add a second subject",
      "Use the grade limits of my school",
      "Show how my marks went over the year",
    ],
  },
  {
    id: "flashcards",
    title: "Flashcards",
    about: "Paste notes, learn them",
    group: "Tools",
    ideas: [
      "Make cards from my notes",
      "Show which cards I miss most",
      "Add a round against the clock",
    ],
  },
  {
    id: "stream-overlay",
    title: "Stream overlay",
    about: "Camera frame, goal bar, waiting screen",
    group: "Stream",
    ideas: [
      "Make the camera frame glow like neon",
      "Add a death counter I can press",
      "Put my own logo on the waiting screen",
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
    group: "Tools",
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
    group: "Code",
    ideas: ["Add a command for quotes", "Let it play rock, paper, scissors", "Give it a name"],
  },
  {
    id: "react-site",
    title: "React site",
    about: "Vite, React and TypeScript. Needs Node.js",
    group: "Code",
    ideas: [
      "Add a sound when a round ends",
      "Keep a list of finished rounds",
      "Turn it into a page for my project",
    ],
  },
  {
    id: "small-api",
    title: "Small API",
    about: "Routes, checks and tests. Needs Node.js",
    group: "Code",
    ideas: ["Keep notes after a restart", "Add sign-in with a key", "Let me edit a note"],
  },
  {
    id: "command-tool",
    title: "Command line tool",
    about: "Counts a project's lines. Needs Node.js",
    group: "Code",
    ideas: ["Add --skip for folders", "Find the biggest files", "Colour the output"],
  },
  {
    id: "browser-extension",
    title: "Browser extension",
    about: "Copy clean links. Chrome or Edge",
    group: "Code",
    ideas: ["Add a keyboard shortcut", "Remember the last five links", "Make a QR code"],
  },
  {
    id: "portfolio",
    title: "Portfolio",
    about: "Your work on one page. No installing",
    group: "Code",
    ideas: ["Ask me about my projects and fill them in", "Add a page per project", "Add pictures"],
  },
];

/** For everybody who does not code. */
export const PLAIN = STARTERS.filter((s) => s.group !== "Code");
/** For people who can code their own come first. */
export const FOR_CODERS = [...STARTERS.filter((s) => s.group === "Code"), ...PLAIN];

export const GROUPS = ["All", "Code", "Games", "Tools", "Stream", "Pages"] as const;

/** A tab is shown for so many things or more. Fewer are found under All. */
export const TAB_FROM = 3;

/** The starter a folder of this name was made from: "taco-shop" or "taco-shop-2". */
export const starterOf = (folder: string) =>
  STARTERS.find((s) => new RegExp(`^${s.id}(-\\d+)?$`).test(folder));
