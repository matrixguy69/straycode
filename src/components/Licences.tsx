import { ChevronDown, Search } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { matchesQuery, Query } from "./settingsUi";

interface All {
  parts: { name: string; version: string; licence: string; home: string; texts: number[] }[];
  words: string[];
}

/** What this app is built from, with the licence of each part as its authors wrote it. */
export function Licences() {
  const outer = useContext(Query);
  const [all, setAll] = useState<All | null>(null);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const wanted = !outer || matchesQuery(outer, "licences licenses open source credits thanks");
  useEffect(() => {
    // Half a megabyte of legal text: only loaded when somebody looks.
    if (wanted) void import("../assets/licences.json").then((m) => setAll(m.default as All));
  }, [wanted]);
  if (!wanted) return null;
  const found = all?.parts.filter((p) => matchesQuery(typed, p.name, p.licence)) ?? [];
  return (
    <section data-setting="" className="mb-9">
      <h3 className="font-semibold">Built with</h3>
      <p className="mt-0.5 mb-3 text-pretty text-muted">
        Straycode stands on the work of many people{all && `: ${all.parts.length} open parts`}.
        Thank you. Their licences are here in full.
      </p>
      <label className="mb-2 flex h-9 items-center gap-2.5 rounded-md border border-rule bg-box px-3 transition-colors focus-within:border-edge hover:border-edge">
        <Search size={15} className="shrink-0 text-muted" aria-hidden="true" />
        <input
          aria-label="Search licences"
          value={typed}
          spellCheck={false}
          placeholder="Search by name or licence"
          onChange={(e) => setTyped(e.target.value)}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
        />
      </label>
      <ul
        aria-label="Licences"
        className="max-h-[28rem] overflow-y-auto rounded-lg border border-rule bg-box px-4"
      >
        {found.map((p) => {
          const id = `${p.name} ${p.version}`;
          const on = open === id;
          return (
            <li key={id} className="border-b border-rule last:border-0">
              <button
                type="button"
                aria-expanded={on}
                onClick={() => setOpen(on ? null : id)}
                className="group flex w-full items-center gap-3 py-2 text-left"
              >
                <ChevronDown
                  size={14}
                  aria-hidden="true"
                  className={`shrink-0 text-muted transition-transform group-hover:text-text ${on ? "" : "-rotate-90"}`}
                />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="shrink-0 text-sm text-muted">{p.licence}</span>
              </button>
              {on && (
                <div className="fade-in selectable mb-3 grid gap-3 rounded-md bg-wing px-4 py-3 text-sm">
                  <p className="break-all text-muted">
                    {p.version && `Version ${p.version}. `}
                    {p.home}
                  </p>
                  {p.texts.map((t) => (
                    <pre key={t} className="font-mono text-xs break-words whitespace-pre-wrap">
                      {all?.words[t]}
                    </pre>
                  ))}
                </div>
              )}
            </li>
          );
        })}
        {all && !found.length && (
          <li role="status" className="py-4 text-center text-muted">
            Nothing found.
          </li>
        )}
      </ul>
    </section>
  );
}
