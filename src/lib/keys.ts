const isMac = navigator.userAgent.includes("Mac");

/** Shortcuts are written as "Mod+Shift+P"; Mod is Ctrl, or Cmd on a Mac. */
export function showKeys(keys: string): string {
  const arrows = keys.replace("ArrowUp", "↑").replace("ArrowDown", "↓");
  return isMac
    ? arrows.replace("Mod", "⌘").replace("Shift", "⇧").replace("Alt", "⌥")
    : arrows.replace("Mod", "Ctrl");
}

export function matches(keys: string, e: KeyboardEvent): boolean {
  const parts = keys.split("+");
  const key = parts.pop() ?? "";
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const otherMod = isMac ? e.ctrlKey : e.metaKey;
  return (
    e.key.toLowerCase() === key.toLowerCase() &&
    mod === parts.includes("Mod") &&
    !otherMod &&
    e.shiftKey === parts.includes("Shift") &&
    e.altKey === parts.includes("Alt")
  );
}
