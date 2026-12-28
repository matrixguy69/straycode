import { useEffect, useState } from "react";
import { api, type Played } from "../../lib/api";
import type { Best } from "../../lib/gameTalk";
import { useApp } from "../../state/store";

/** How the games went, by project. Read when it is first needed, and after scores were cleared. */
export function usePlays(): Map<number, Played> {
  const [plays, setPlays] = useState<Map<number, Played>>(() => new Map());
  const cleared = useApp((s) => s.cleared);
  // biome-ignore lint/correctness/useExhaustiveDependencies: cleared scores are gone here too
  useEffect(() => {
    let here = true;
    api.plays().then(
      (all) => here && setPlays(new Map(all.map((p) => [p.project, p]))),
      // Without them the cards are as they were before there were scores.
      () => here && setPlays(new Map()),
    );
    return () => {
      here = false;
    };
  }, [cleared]);
  return plays;
}

/** The best score of one of them. */
export const bestOf = (played: Played | undefined): Best | null =>
  played && played.best !== null ? { score: played.best, unit: played.unit } : null;
