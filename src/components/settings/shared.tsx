import { useCallback, useEffect, useState } from "react";
import { api, type Space, toAppError } from "../../lib/api";
import { ask, changeSettings, notify, resetSettings } from "../../state/actions";
import type { Settings } from "../../state/settings";
import { useApp } from "../../state/store";
import { Row } from "../settingsUi";

/** What the settings of both faces have in common. */

const fail = (e: unknown) => notify(toAppError(e).message, "error");

const themes: { id: Settings["theme"]; label: string; preview: string[] }[] = [
  { id: "system", label: "Match Windows", preview: ["dark", "light"] },
  { id: "dark", label: "Dark", preview: ["dark"] },
  { id: "light", label: "Light", preview: ["light"] },
  { id: "grey", label: "Grey", preview: ["grey"] },
  { id: "midnight", label: "Midnight", preview: ["midnight"] },
  { id: "ember", label: "Ember", preview: ["ember"] },
  { id: "forest", label: "Forest", preview: ["forest"] },
  { id: "plum", label: "Plum", preview: ["plum"] },
  { id: "contrast", label: "High contrast", preview: ["contrast"] },
  { id: "paper", label: "Paper", preview: ["paper"] },
  { id: "mint", label: "Mint", preview: ["mint"] },
  { id: "sky", label: "Sky", preview: ["sky"] },
];

/** A tiny drawing of the app in the theme's real colours. */
const Preview = ({ theme }: { theme: string }) => (
  <span data-theme={theme} className="flex h-full flex-1 bg-wing">
    <span className="grid w-1/3 content-start gap-2 p-2">
      {[0, 1, 2].map((n) => (
        <span key={n} className="h-1 rounded-full bg-edge" />
      ))}
    </span>
    <span className="flex flex-1 flex-col gap-2 bg-stage p-2">
      <span className="h-3 w-2/3 self-end rounded-sm bg-raised" />
      <span className="h-1 w-4/5 rounded-full bg-text" />
      <span className="h-1 w-1/3 rounded-full bg-track" />
      <span className="h-1 w-3/5 rounded-full bg-muted" />
      <span className="mt-auto h-4 rounded-sm bg-raised" />
    </span>
  </span>
);

/** Every theme as a small picture. */
export function ThemePicker() {
  const theme = useApp((s) => s.settings.theme);
  const own = useApp((s) => s.settings.myTheme);
  return (
    <Row
      label="Theme"
      keywords="dark light colour color mode midnight ember forest plum contrast paper mint sky"
      stacked
    >
      <div
        role="radiogroup"
        aria-label="Theme"
        className="grid max-w-[620px] grid-cols-4 gap-3 @max-lg:grid-cols-3"
      >
        {[
          ...themes,
          ...(own ? [{ id: "mine" as const, label: own.name, preview: ["mine"] }] : []),
        ].map((t) => (
          <label key={t.id} className="group">
            <input
              type="radio"
              name="theme"
              className="peer sr-only"
              checked={theme === t.id}
              onChange={() => changeSettings({ theme: t.id })}
            />
            <span className="flex h-20 overflow-hidden rounded-lg border border-rule outline-2 outline-transparent group-hover:border-edge peer-checked:outline-text peer-focus-visible:outline-offset-2 peer-focus-visible:outline-text">
              {t.preview.map((p) => (
                <Preview key={p} theme={p} />
              ))}
            </span>
            <span className="mt-2 block text-muted peer-checked:text-text">{t.label}</span>
          </label>
        ))}
      </div>
    </Row>
  );
}

const ACCENTS: [Settings["accent"], string][] = [
  ["theme", "The theme's own"],
  ["blue", "Blue"],
  ["green", "Green"],
  ["orange", "Orange"],
  ["pink", "Pink"],
  ["purple", "Purple"],
  ["red", "Red"],
];

/** The one colour that switches, bars and marks have. */
export function Accent() {
  const accent = useApp((s) => s.settings.accent);
  return (
    <Row
      label="Colour"
      hint="For switches, charts and what is going on now."
      keywords="accent color blue green orange pink purple red"
    >
      <div role="radiogroup" aria-label="Colour" className="flex gap-2">
        {ACCENTS.map(([id, name]) => (
          <label key={id} data-tip={name}>
            <input
              type="radio"
              name="accent"
              aria-label={name}
              className="peer sr-only"
              checked={accent === id}
              onChange={() => changeSettings({ accent: id })}
            />
            <span
              data-accent={id}
              data-theme={id === "theme" ? document.documentElement.dataset.theme : undefined}
              className="grid size-6 place-items-center rounded-full bg-switch text-xs font-semibold text-white outline-2 outline-offset-2 outline-transparent transition-transform hover:scale-110 active:scale-95 peer-checked:outline-text peer-focus-visible:outline-text"
            >
              {id === "theme" && "A"}
            </span>
          </label>
        ))}
      </div>
    </Row>
  );
}

/** How much room is taken, and the words for making some. */
export interface Clearing {
  /** 0 days: all of them. */
  title: (days: number) => string;
  body: string;
  yes: string;
}
export function useSpace() {
  const [space, setSpace] = useState<Space | null>(null);
  useEffect(() => {
    api.space().then(setSpace, fail);
  }, []);
  const clear = useCallback(async (days: number, words: Clearing) => {
    const answer = await ask({
      title: words.title(days),
      body: words.body,
      actions: [{ id: "delete", label: words.yes, kind: "danger" }],
    });
    if (!answer) return;
    try {
      await api.clearCopies(days);
      setSpace(await api.space());
    } catch (e) {
      fail(e);
    }
  }, []);
  return { space, clear };
}

export async function askReset(body: string) {
  const answer = await ask({
    title: "Reset all settings?",
    body,
    actions: [{ id: "reset", label: "Reset", kind: "danger" }],
  });
  if (answer) resetSettings();
}
