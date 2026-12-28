import { type ComponentProps, useLayoutEffect } from "react";
import { holdPages } from "../state/secret";
import { field } from "./settingsUi";

/**
 * The one field for a key, a token or a password. While it is there, every page
 * that is not ours is gone from all windows of the app: see `state/secret.ts`.
 * A test makes sure that no other field is used for a secret.
 */
export function SecretField({
  className = "",
  ...rest
}: Omit<ComponentProps<"input">, "type" | "autoComplete" | "spellCheck">) {
  // Before it is on screen, so nobody can type into it earlier.
  useLayoutEffect(holdPages, []);
  return (
    <input
      // Not a password field: the web view would offer to remember it.
      type="text"
      autoComplete="off"
      spellCheck={false}
      className={`${field} h-8 font-mono text-sm [-webkit-text-security:disc] ${className}`}
      {...rest}
    />
  );
}
