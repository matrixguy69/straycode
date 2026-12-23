import type { Run, Step } from "./api";

/** Tells which steps a changed message replaced. The same rule as `branch::current` in Rust. */
function replaced(steps: Step[]): (id: number) => boolean {
  const gone = steps.flatMap(({ id, body }) =>
    body.kind === "rewound" && body.from < id ? [[body.from, id] as const] : [],
  );
  return (id) => gone.some(([from, to]) => id >= from && id < to);
}

/** Steps that still count, without those replaced by a changed message. */
export function current(steps: Step[]): Step[] {
  const gone = replaced(steps);
  const left = steps.filter((s) => !gone(s.id));
  return left.length === steps.length ? steps : left;
}

export interface Piece {
  run: Run;
  steps: Step[];
  /** What came after in this run was replaced, so it does not end here. */
  cut: boolean;
}
/** A run that counts, or neighbours that were replaced and are folded together. */
export type Part = { aside: false; piece: Piece } | { aside: true; pieces: Piece[] };

/** A conversation in the order it is shown. */
export function parts(runs: Run[], steps: Step[]): Part[] {
  const gone = replaced(steps);
  const runOf = new Map<number, number>();
  const byRun = new Map<number, Step[]>();
  for (const s of steps) {
    runOf.set(s.id, s.run);
    const own = byRun.get(s.run);
    if (own) own.push(s);
    else byRun.set(s.run, [s]);
  }
  // A run that failed before its first step has nothing to go by but its place.
  const between = steps.flatMap(({ run, body }) =>
    body.kind === "rewound" ? [[runOf.get(body.from) ?? run, run] as const] : [],
  );
  const out: Part[] = [];
  const putAside = (piece: Piece) => {
    const last = out.at(-1);
    if (last?.aside) last.pieces.push(piece);
    else out.push({ aside: true, pieces: [piece] });
  };
  for (const run of runs) {
    const own = byRun.get(run.id) ?? [];
    const old = own.filter((s) => gone(s.id));
    if (own.length ? old.length === own.length : between.some(([a, b]) => run.id > a && run.id < b))
      putAside({ run, steps: own, cut: false });
    else if (!old.length) out.push({ aside: false, piece: { run, steps: own, cut: false } });
    else {
      const kept = own.filter((s) => !gone(s.id));
      out.push({ aside: false, piece: { run, steps: kept, cut: true } });
      putAside({ run, steps: old, cut: false });
    }
  }
  return out;
}
