import { useEffect, useRef } from "react";
import code from "../assets/welcome/code.webp";
import play from "../assets/welcome/play.webp";
import { chooseFace } from "../state/actions";
import { PerchedPet } from "./Pet";

const FACES = [
  {
    coder: false,
    name: "I'm new to this",
    about: "Play a game, change how it works, or ask for one of your own. You never see code.",
    picture: play,
  },
  {
    coder: true,
    name: "I can code",
    about: "An agent that works in your folders, with a terminal, Git and changes you can review.",
    picture: code,
  },
];

/** The first thing anybody sees, once: who is it for? */
export function Welcome() {
  const page = useRef<HTMLElement>(null);
  // Tab begins at the answers, but none of them looks chosen already.
  useEffect(() => page.current?.focus({ preventScroll: true }), []);
  return (
    <main
      ref={page}
      tabIndex={-1}
      className="@container h-full min-w-0 flex-1 overflow-y-auto bg-stage outline-none"
    >
      <div className="mx-auto flex min-h-full w-full max-w-[960px] flex-col justify-center px-8 py-8 @max-[760px]:px-5 @max-[760px]:py-4">
        <h1 className="mb-16 text-center font-pixel text-4xl text-balance @max-[760px]:mb-5 @max-[760px]:text-3xl">
          Hi! How do you want to start?
        </h1>
        <ul className="grid grid-cols-2 gap-6 @max-[560px]:grid-cols-1 @max-[760px]:gap-4">
          {FACES.map((f, i) => (
            <li key={f.name} className="relative">
              {i === 0 && (
                <div className="@max-[760px]:hidden">
                  <PerchedPet size={3} roam={0} />
                </div>
              )}
              <button
                type="button"
                onClick={() => chooseFace(f.coder)}
                className="tile group flex h-full w-full flex-col overflow-hidden rounded-lg border-2 border-rule bg-box text-left hover:border-text focus-visible:outline-offset-2"
              >
                <img
                  src={f.picture}
                  alt=""
                  draggable={false}
                  className="block aspect-[16/10] w-full border-b border-rule object-cover object-top @max-[760px]:aspect-[2/1]"
                />
                <span className="block px-5 pt-4 pb-5 @max-[760px]:px-4 @max-[760px]:py-3">
                  <span className="block font-pixel text-3xl leading-none @max-[760px]:text-pixel">
                    {f.name}
                  </span>
                  <span className="mt-2 block text-pretty text-muted">{f.about}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-center text-pretty text-muted @max-[760px]:mt-4">
          You can switch any time, at the top of the window. Nothing gets lost.
        </p>
      </div>
    </main>
  );
}
