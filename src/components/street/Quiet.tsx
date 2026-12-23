import { useState } from "react";
import { STARTERS } from "../../lib/starters";
import { openStarter } from "../../state/actions";
import { useApp } from "../../state/store";
import { PerchedPet } from "../Pet";
import { Poster } from "../Poster";
import { PromptBox } from "../PromptBox";
import { Scene } from "../Scene";

/** The first screen without the street: one question, and three things to play. */
export function Quiet() {
  const scene = useApp((s) => s.settings.scene);
  const opening = useApp((s) => s.opening);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <>
      {/* Another picture the user chose; the street itself has no room here. */}
      {scene !== "street" && <Scene />}
      <div className="h-full overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col justify-center px-6 pt-10 pb-12 @max-[560px]:pt-6 @max-[560px]:pb-6">
          <h1 className="pb-6 font-pixel text-4xl text-balance @min-[640px]:pr-28 @max-[640px]:text-3xl">
            What do you want to make?
          </h1>
          <div className="@max-[560px]:hidden">
            <PerchedPet roam={0.25} size={4} />
          </div>
          <PromptBox slim placeholder="A game, a page, a quiz" />
          <h2 className="mt-10 mb-3 font-medium text-muted @max-[560px]:mt-6">
            Or play one right now
          </h2>
          <ul className="grid grid-cols-3 gap-3">
            {STARTERS.filter((s) => s.group !== "Bots")
              .slice(0, 3)
              .map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    disabled={opening}
                    aria-busy={busy === s.id || undefined}
                    onClick={async () => {
                      setBusy(s.id);
                      await openStarter(s.id);
                      setBusy(null);
                    }}
                    className={`tile group block w-full overflow-hidden rounded-lg border border-rule bg-box text-left ${opening && busy !== s.id ? "opacity-40" : ""}`}
                  >
                    <span className="block aspect-[16/10] overflow-hidden border-b border-rule">
                      <Poster id={s.id} />
                    </span>
                    <span className="block truncate px-3 py-2">{s.title}</span>
                  </button>
                  {busy === s.id && <span className="shuttle mt-1 block" />}
                </li>
              ))}
          </ul>
        </div>
      </div>
    </>
  );
}
