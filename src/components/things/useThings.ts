import { useEffect, useMemo, useState } from "react";
import { type Anywhere, api, type Made, type ProjectRow } from "../../lib/api";
import { starterOf } from "../../lib/starters";
import type { Thing } from "../../lib/things";
import { useApp } from "../../state/store";
import { firstPage } from "../LivePreview";

/** What was made here, read again whenever a run ends or the list changes. */
export function useMade(): Made[] | null {
  const [made, setMade] = useState<Made[] | null>(null);
  const running = useApp((s) => s.running);
  const projects = useApp((s) => s.projects);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a run may have made something, and a deleted one must go
  useEffect(() => {
    api.library().then(setMade, () => setMade([]));
  }, [running, projects]);
  return made;
}

/**
 * Everything the user has, what was opened last first. Several pages of one
 * project are one thing: it is opened and sent as one.
 */
export function thingsOf(made: Made[], projects: ProjectRow[], tasks: Anywhere[] = []): Thing[] {
  const pages = new Map<number, Made[]>();
  for (const m of made) pages.set(m.project, [...(pages.get(m.project) ?? []), m]);
  const worked = new Map<number, number>();
  for (const { project, task } of tasks)
    worked.set(project, Math.max(worked.get(project) ?? 0, task.updated));
  // The list of projects ends somewhere, and what was made in the others is still there.
  const known = new Set(projects.map((p) => p.id));
  const others = [...pages.values()].flatMap(([m]) =>
    m && !known.has(m.project) ? [{ id: m.project, name: m.name }] : [],
  );
  const rows: { id: number; name: string; given?: string | null }[] = [
    ...projects.filter((p) => p.available),
    ...others,
  ];
  const all = rows.map((p): Thing => {
    const mine = pages.get(p.id) ?? [];
    const page = firstPage(mine.map((m) => m.page));
    const m = mine.find((one) => one.page === page) ?? mine[0];
    const starter = starterOf(p.name);
    return {
      key: m ? `${p.id}/${m.page}` : String(p.id),
      project: p.id,
      // A starter nobody asked to change yet has the name of its folder.
      name: p.given || m?.title.trim() || starter?.title || p.name,
      starter,
      task: m?.task ?? null,
      page: m?.page ?? (starter && starter.group !== "Code" ? "index.html" : null),
      picture: m?.picture || null,
      at: Math.max(m?.at ?? 0, worked.get(p.id) ?? 0) || null,
    };
  });
  // Of two that are called the same, the later one has a number in its folder.
  const names = new Map<string, number>();
  for (const t of all) names.set(t.name, (names.get(t.name) ?? 0) + 1);
  return all.map((t, i) => {
    const number = /-(\d+)$/.exec(rows[i]?.name ?? "")?.[1];
    return number && (names.get(t.name) ?? 0) > 1 ? { ...t, name: `${t.name} ${number}` } : t;
  });
}

/** The same, from the list as `useMade` has it. Null until that is known. */
export function useThings(made: Made[] | null): Thing[] | null {
  const projects = useApp((s) => s.projects);
  const everywhere = useApp((s) => s.everywhere);
  return useMemo(() => made && thingsOf(made, projects, everywhere), [made, projects, everywhere]);
}
