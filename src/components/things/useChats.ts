import { useEffect, useMemo, useState } from "react";
import { type Anywhere, api } from "../../lib/api";
import { answerLine, chatName, question } from "../../lib/thingsChats";
import { useApp } from "../../state/store";

export interface Chat {
  project: number;
  task: number;
  name: string;
  /** One line of the answer. Empty until it was read, or when there is none. */
  answer: string;
}

/** What was read of a chat, as long as nothing new was said in it. */
const read = new Map<string, { said: string[]; answer: string }>();
const keyOf = ({ task }: Anywhere) => `${task.id}/${task.updated}`;

async function look(chat: Anywhere) {
  const { steps } = await api.taskHistory(chat.project, chat.task.id);
  const said: string[] = [];
  let answer = "";
  for (const { body } of steps) {
    if (body.kind === "user") said.push(body.text);
    else if (body.kind === "say" && !answer && said.some(question))
      // The first answer to what the chat is called after, not to a hello.
      answer = answerLine(body.text);
    if (answer) break;
  }
  // Nothing but hellos: then what was said back.
  if (!answer) {
    const any = steps.find((s) => s.body.kind === "say")?.body;
    if (any?.kind === "say") answer = answerLine(any.text);
  }
  return { said, answer };
}

/**
 * The conversations without anything made in them, the newest first. Beginners
 * have no other list to find them in. The first `many` are read, one after the
 * other, for a name that says something and a line of the answer.
 */
export function useChats(many: number): Chat[] {
  const everywhere = useApp((s) => s.everywhere);
  const all = useMemo(
    () => everywhere.filter((a) => a.chat).sort((a, b) => b.task.updated - a.task.updated),
    [everywhere],
  );
  const [done, setDone] = useState(0);
  useEffect(() => {
    let gone = false;
    const wait = all.slice(0, many).filter((c) => !read.has(keyOf(c)));
    void (async () => {
      for (const chat of wait) {
        const found = await look(chat).catch(() => ({ said: [], answer: "" }));
        if (gone) return;
        read.set(keyOf(chat), found);
      }
      if (wait.length) setDone((n) => n + 1);
    })();
    return () => {
      gone = true;
    };
  }, [all, many]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `done` says that more was read
  return useMemo(
    () =>
      all.map((c) => {
        const known = read.get(keyOf(c));
        return {
          project: c.project,
          task: c.task.id,
          name: chatName(c.task.title, [c.task.request, ...(known?.said ?? [])]),
          answer: known?.answer ?? "",
        };
      }),
    [all, done],
  );
}
