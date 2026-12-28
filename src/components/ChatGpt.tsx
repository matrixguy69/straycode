import { useEffect, useState } from "react";
import { api, type Service, toAppError } from "../lib/api";
import { notify } from "../state/actions";
import { Button } from "./ui";

/** undefined: being looked up. null: nobody is signed in any more. unknown: it could not be read. */
export type ChatGptAccount = { email: string | null } | null | "unknown" | undefined;

/** Who is signed in with ChatGPT. Asked again whenever it was connected again. */
export function useChatGpt(service: Service | undefined): ChatGptAccount {
  const [account, setAccount] = useState<ChatGptAccount>();
  const since = service?.id === "chatgpt" ? service.fetched : null;
  useEffect(() => {
    if (since === null) return;
    let stale = false;
    api.chatGptAccount().then(
      (a) => !stale && setAccount(a),
      () => !stale && setAccount("unknown"),
    );
    return () => {
      stale = true;
    };
  }, [since]);
  return account;
}

/** One sentence about the account, with the words OpenAI asks for. */
export const accountText = (account: ChatGptAccount) =>
  account === undefined
    ? "Looking up the account"
    : account === null
      ? "You are signed out. Sign in again to use it."
      : account === "unknown"
        ? "Using ChatGPT plan. The account could not be read."
        : `Using ChatGPT plan${account.email ? ` of ${account.email}` : ""}`;

/** The usage page of ChatGPT itself. There the limit for this app is set, too. */
export const ManageUsage = () => (
  <Button
    onClick={() =>
      api.openServicePage("chatgpt", false).catch((e) => notify(toAppError(e).message, "error"))
    }
  >
    Manage usage
  </Button>
);
