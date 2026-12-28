import { useEffect, useState } from "react";
import { rounds, site } from "./content";

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function Timer() {
  const [length, setLength] = useState(rounds[1].minutes * 60);
  const [left, setLeft] = useState(length);
  const [running, setRunning] = useState(false);
  const [task, setTask] = useState("");

  useEffect(() => {
    if (!running) return;
    // Browsers slow down timers in hidden tabs, so the end time is what counts.
    const end = Date.now() + left * 1000;
    const tick = setInterval(() => {
      const rest = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(rest);
      if (rest === 0) setRunning(false);
    }, 250);
    return () => clearInterval(tick);
    // `left` is read only when a run starts; listing it would restart the clock.
  }, [running]);

  useEffect(() => {
    document.title = running ? `${clock(left)} · ${site.name}` : `${site.name}, a focus timer`;
  }, [running, left]);

  const choose = (minutes: number) => {
    setRunning(false);
    setLength(minutes * 60);
    setLeft(minutes * 60);
  };

  const done = left === 0;
  const action = running ? "Pause" : done ? "Again" : left < length ? "Carry on" : "Start";

  return (
    <section className="timer" aria-label="Focus timer">
      <div className="lengths" role="group" aria-label="Length of the round">
        {rounds.map((r) => (
          <button
            key={r.minutes}
            type="button"
            aria-pressed={length === r.minutes * 60}
            onClick={() => choose(r.minutes)}
          >
            <b>{r.minutes} min</b>
            <span>{r.label}</span>
          </button>
        ))}
      </div>

      <div className="dial">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="54" />
          {/* Not drawn at the start: its round end would show as a stray dot. */}
          {left < length && (
            <circle
              className="passed"
              cx="60"
              cy="60"
              r="54"
              pathLength="100"
              strokeDasharray="100"
              strokeDashoffset={(left / length) * 100}
            />
          )}
        </svg>
        <output>{clock(left)}</output>
        <p aria-live="polite">{done ? "Round done. Stand up." : task || "Ready when you are"}</p>
      </div>

      <input
        value={task}
        onChange={(e) => setTask(e.target.value)}
        placeholder="What are you working on?"
        aria-label="Task"
        maxLength={60}
      />
      <div className="controls">
        <button
          type="button"
          className="main"
          onClick={() => {
            if (done) setLeft(length);
            setRunning(!running);
          }}
        >
          {action}
        </button>
        <button type="button" onClick={() => choose(length / 60)} disabled={left === length}>
          Reset
        </button>
      </div>
    </section>
  );
}
