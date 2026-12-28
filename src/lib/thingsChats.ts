/** What a chat is called in "My things", and what of it is shown there. */

/** Words that only open a conversation, and say nothing about it. */
const HELLO =
  /^(?:(?:hi+|hey+|hello+|hallo|heya|hiya|yo+|sup|moin|servus|hola|salut|test(?:ing)?|ok(?:ay)?|thanks?|thx|please|pls|there|bro|bruh|dude|man|cat|kitty|what'?s up|whats up|wassup|how are (?:you|u)|how r u|how'?s it going|how is it going|good (?:morning|afternoon|evening)|are (?:you|u) there|anyone there)(?=$|[^\p{L}\p{N}'])[^\p{L}\p{N}]*)+/iu;

const MOST_NAME = 90;
const MOST_LINE = 160;

const short = (text: string, most: number) => {
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), most / 2)).trimEnd()}…`;
};

/** The first sentence, with what ends it. Not after "e.g." or in "3.5". */
const sentence = (text: string) => /^.{12,}?[.!?…](?=\s+\p{Lu}|\s*$)/u.exec(text)?.[0] ?? text;

/** What was really asked, or nothing where somebody only said hello. */
export function question(said: string): string {
  const flat = said.replace(/\s+/g, " ").trim();
  const rest = flat
    .replace(HELLO, "")
    .replace(/[\s,]+(?:pls+|plz|please|thx|thanks|thank you)[\s.!]*$/i, "")
    .trim();
  if (!/[\p{L}\p{N}]/u.test(rest)) return "";
  const first = short(sentence(rest), MOST_NAME);
  return first.charAt(0).toUpperCase() + first.slice(1);
}

/** The name of a chat: the first thing in it that says what it is about. */
export function chatName(title: string | null, said: string[]): string {
  if (title?.trim()) return title.trim();
  for (const text of said) {
    const name = question(text);
    if (name) return name;
  }
  return "Short chat";
}

/** An answer as one plain line. */
export function answerLine(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    // A heading, a table and a line across say nothing by themselves.
    .replace(/^\s*(?:#{1,6}\s.*|\|.*|[-*_]{3,}\s*)$/gm, " ")
    .replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`|~~)/g, "")
    .replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\W|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
  return short(plain, MOST_LINE);
}
