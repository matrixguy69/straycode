import { expect, test } from "vitest";
import toolbox from "../../crates/core/src/toolbox.rs?raw";
import { CATALOG, GROUPS, isHere, isOnline } from "./connectorCatalog";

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
  const starts = {
    "Node.js": "npx -y ",
    "uv (Python)": "uvx ",
    Docker: "docker run -i --rm ",
    "Roblox Studio": "%LOCALAPPDATA%\\Roblox\\",
    GDevelop: "http://127.0.0.1:",
  };
  for (const p of CATALOG) {
    expect(p.name.length, p.id).toBeLessThanOrEqual(40);
    // Settings that are no secret may stand in front: see `prepare` in mcp.rs.
    const program = p.command.replace(/^([A-Z][A-Z0-9_]* *= *[A-Za-z0-9._-]+ )+/, "");
    if (p.needs) expect(program.startsWith(starts[p.needs]), p.command).toBe(true);
    else {
      expect(p.command, p.id).toMatch(/^https:\/\/[a-z0-9./-]+$/);
      expect(p.online && isOnline(p.command), p.id).toBe(true);
      expect(!!p.signIn && !!p.key, p.id).toBe(false);
    }
    // There is no shell, and npx is a batch file on Windows: none of these would work.
    // Only the place of the user's own programs is filled in, at the very start.
    expect(p.command.replace(/^%LOCALAPPDATA%/, ""), p.id).not.toMatch(/[%"'!&|<>^$;]/);
    expect(GROUPS.some((g) => g.id === p.group)).toBe(true);
  }
});

test("engines come first, with what to do before and what can go wrong", () => {
  expect(GROUPS[0].id).toBe("engines");
  const engines = CATALOG.filter((p) => p.group === "engines");
  expect(engines.map((p) => p.id)).toEqual(["roblox", "gdevelop", "godot", "gamemaker"]);
  expect(CATALOG.slice(0, engines.length)).toEqual(engines);
  for (const p of engines) {
    expect(p.setup?.length, p.id).toBeGreaterThan(1);
    expect(p.careful, p.id).toBeTruthy();
  }
  // The same line as in the core, or the rules for engines would not count for it.
  for (const p of engines.filter((e) => e.id !== "gamemaker"))
    expect(toolbox.includes(p.command), p.id).toBe(true);
});

test("only this PC counts as here", () => {
  for (const a of ["http://127.0.0.1:52520/mcp", "http://localhost/x", "https://[::1]:9/"])
    expect(isHere(a), a).toBe(true);
  for (const a of ["https://127.0.0.1.example.com/", "https://localhost.example.com/", "npx x"])
    expect(isHere(a), a).toBe(false);
});

test("no entry asks for a cookie", () => {
  expect(JSON.stringify(CATALOG)).not.toMatch(/roblosecurity/i);
});

test("keys go into a variable that looks like a key, never into the command", () => {
  for (const { id, key, command } of CATALOG) {
    if (!key) continue;
    // The same rule as check_key_name in the core.
    expect(key.name, id).toMatch(/^[A-Z][A-Z0-9_]{0,59}$/);
    expect(key.name, id).toMatch(/KEY|TOKEN/);
    expect(key.name, id).not.toMatch(/^(PATH|NODE_|PYTHON|COMSPEC|SYSTEMROOT|WINDIR|TEMP|TMP)/);
    // A page, or the place in the program itself.
    if (!isHere(command)) expect(key.page, id).toMatch(/^https:\/\//);
    expect(command, id).not.toMatch(/key=|token=/i);
  }
});
