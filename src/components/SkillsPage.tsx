import { ChevronDown } from "lucide-react";
import { useContext, useEffect, useId, useState } from "react";
import { api, type Skill } from "../lib/api";
import { changeSettings } from "../state/actions";
import { useApp } from "../state/store";
import { Prose } from "./Prose";
import { Group, matchesQuery, Query, Row } from "./settingsUi";
import { Switch } from "./ui";

const PARTS = [
  {
    from: "app",
    title: "Built in",
    none: "",
  },
  {
    from: "project",
    title: "In this project",
    none: "None. A project keeps them in .claude/skills, each in a folder with a SKILL.md.",
  },
  {
    from: "mine",
    title: "Yours, for every project",
    none: "None. They are kept in .claude/skills in your user folder, where other agents find them too.",
  },
] as const;

/** "fix-bug" as people write it. */
const spoken = (name: string) => {
  const words = name.replace(/[-_]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Switched on or off, as it is saved. */
export function flipped(chosen: string[], skill: Pick<Skill, "id" | "from">, on: boolean) {
  const rest = chosen.filter((c) => c !== skill.id && c !== `-${skill.id}`);
  if (skill.from === "app") return on ? rest : [...rest, `-${skill.id}`];
  return on ? [...rest, skill.id] : rest;
}

function One({ skill }: { skill: Skill }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const chosen = useApp((s) => s.settings.skills);
  const on = skill.from === "app" ? !chosen.includes(`-${skill.id}`) : chosen.includes(skill.id);
  return (
    <li data-setting="" className="border-b border-rule last:border-0">
      <div className="flex items-center gap-4 py-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="group -mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1 text-left answers"
        >
          <ChevronDown
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className={`shrink-0 text-muted transition-transform group-hover:text-text ${open ? "" : "-rotate-90"}`}
          />
          <span className="min-w-0">
            <span className="block font-medium">{spoken(skill.name)}</span>
            <span
              className={`block text-sm text-muted ${open ? "" : "truncate"}`}
              data-tip={open ? undefined : skill.detail}
            >
              {skill.detail}
            </span>
          </span>
        </button>
        <Switch
          aria-label={`Use ${spoken(skill.name)}`}
          checked={on}
          onChange={(e) => changeSettings({ skills: flipped(chosen, skill, e.target.checked) })}
        />
      </div>
      {open && (
        <div
          id={id}
          className="fade-in selectable mb-3 max-h-80 overflow-y-auto rounded-md bg-wing px-4 py-3 text-sm"
        >
          <Prose text={skill.text} />
        </div>
      )}
    </li>
  );
}

/** Settings page: instructions the agent reads when a job calls for them. */
export function SkillsPage() {
  const project = useApp((s) => s.project?.id);
  const query = useContext(Query);
  const [all, setAll] = useState<Skill[] | null>(null);
  useEffect(() => {
    if (project === undefined) return;
    let late = false;
    api.skills(project, []).then(
      (found) => !late && setAll(found),
      () => !late && setAll([]),
    );
    return () => {
      late = true;
    };
  }, [project]);
  return (
    <>
      {PARTS.map((part) => {
        const own = (all ?? []).filter((s) => s.from === part.from);
        const shown = own.filter((s) =>
          matchesQuery(query, s.name, s.detail, "skill", spoken(s.name)),
        );
        if (query && !shown.length) return null;
        return (
          <Group key={part.from} title={part.title}>
            {part.from !== "app" && own.length > 0 && (
              <Row
                label="Read one before you switch it on"
                hint="A skill tells the agent how to work, so it counts like your own words. Only use those from people you trust."
              />
            )}
            {shown.length > 0 ? (
              <ul aria-label={part.title}>
                {shown.map((s) => (
                  <One key={s.id} skill={s} />
                ))}
              </ul>
            ) : (
              all && <Row label="Nothing here yet" hint={part.none} />
            )}
          </Group>
        );
      })}
      {project === undefined && !query && (
        <p className="text-muted">Open a project to see its skills.</p>
      )}
    </>
  );
}
