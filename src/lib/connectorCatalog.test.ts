import { expect, test } from "vitest";
import { CATALOG, GROUPS, isOnline } from "./connectorCatalog";

test("every connector in the list can really be added", () => {
  const all = (of: (p: (typeof CATALOG)[number]) => string) => new Set(CATALOG.map(of)).size;
  expect(CATALOG.length).toBeGreaterThan(35);
  for (const of of [
    (p: (typeof CATALOG)[number]) => p.id,
    (p: (typeof CATALOG)[number]) => p.name.toLowerCase(),
    (p: (typeof CATALOG)[number]) => p.command,
  ]) {
    expect(all(of)).toBe(CATALOG.length);
  }
  const starts = { "Node.js": "npx -y ", "uv (Python)": "uvx ", Docker: "docker run -i --rm " };
  for (const p of CATALOG) {
    expect(p.name.length, p.id).toBeLessThanOrEqual(40);
    if (p.needs) expect(p.command.startsWith(starts[p.needs]), p.command).toBe(true);
    else {
      expect(p.command, p.id).toMatch(/^https:\/\/[a-z0-9./-]+$/);
      expect(p.online && isOnline(p.command), p.id).toBe(true);
      expect(!!p.signIn && !!p.key, p.id).toBe(false);
    }
    // There is no shell, and npx is a batch file on Windows: none of these would work.
    expect(p.command, p.id).not.toMatch(/[%"'!&|<>^$;]/);
    expect(GROUPS.some((g) => g.id === p.group)).toBe(true);
  }
});

test("keys go into a variable that looks like a key, never into the command", () => {
  for (const { id, key, command } of CATALOG) {
    if (!key) continue;
    // The same rule as check_key_name in the core.
    expect(key.name, id).toMatch(/^[A-Z][A-Z0-9_]{0,59}$/);
    expect(key.name, id).toMatch(/KEY|TOKEN/);
    expect(key.name, id).not.toMatch(/^(PATH|NODE_|PYTHON|COMSPEC|SYSTEMROOT|WINDIR|TEMP|TMP)/);
    expect(key.page, id).toMatch(/^https:\/\//);
    expect(command, id).not.toMatch(/key=|token=/i);
  }
});
