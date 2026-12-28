import { KeyboardOff, ShieldCheck } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { type Guard, guardKeyboard } from "../lib/guard";
import { useTypingSecret } from "../state/secret";
import { Shot } from "./Pictures";
import { Button } from "./ui";

/** What a page may do inside the app: its own scripts, in an origin of their
 * own. It can't open windows, download, or lead this window somewhere else. */
const FRAME = {
  sandbox: "allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock",
  referrerPolicy: "no-referrer",
} as const;

/**
 * The only place in the app where a page stands that is not ours: a game, a
 * preview, a server of the project. It is hostile. While somebody may type a key
 * anywhere, it is not there at all; when it takes the keyboard from somebody who
 * writes, it is stopped.
 */
export function ForeignPage({
  address,
  again,
  reload,
  frame,
  title,
  thing = "page",
  picture,
  inert,
  onLoad,
  enter,
  away,
  className,
}: ForeignPageProps) {
  const secret = useTypingSecret();
  const [writing, setWriting] = useState(false);
  /** Which loading of the page was stopped. */
  const [stopped, setStopped] = useState<string | null>(null);
  const loading = `${address}-${again}`;
  const field = useRef<HTMLElement | null>(null);
  const guard = useRef<Guard | null>(null);
  const now = useRef(loading);
  now.current = loading;
  useEffect(() => {
    const it = guardKeyboard({
      frame: () => frame.current,
      writing: setWriting,
      taken: (from) => {
        field.current = from;
        // At once: every key until then would go to the page.
        flushSync(() => setStopped(now.current));
      },
    });
    guard.current = it;
    return it.stop;
  }, [frame]);
  // Only when it is gone, or it would take the keyboard once more.
  useLayoutEffect(() => {
    if (!stopped) return;
    field.current?.focus();
    field.current = null;
  }, [stopped]);
  // Afterwards it begins anew, and nobody should think that it still goes on.
  const anew = useRef(() => {});
  anew.current = stopped === loading ? () => {} : reload;
  useEffect(() => {
    if (secret) anew.current();
  }, [secret]);

  const gone = secret || stopped === loading;
  useEffect(() => away?.(gone), [away, gone]);

  if (gone)
    return (
      <Instead
        picture={picture}
        sign={secret ? <ShieldCheck {...sign} /> : <KeyboardOff {...sign} />}
        title={
          secret
            ? "Closed while you type your key"
            : `This ${thing} tried to take over the keyboard`
        }
        text={
          secret
            ? `So no ${thing} can read along. It comes back by itself, and what it saved is still there.`
            : "It was stopped, so what you write doesn't go to it."
        }
      >
        {!secret && <Button onClick={reload}>Start it again</Button>}
      </Instead>
    );
  return (
    <>
      <iframe
        key={loading}
        ref={frame}
        title={title}
        src={address}
        inert={inert}
        onLoad={onLoad}
        {...FRAME}
        className={className}
      />
      {/* While somebody writes, the way into the page is a click that we see. */}
      {writing && !inert && (
        <div
          data-pane=""
          aria-hidden="true"
          className="absolute inset-0 z-10"
          onPointerDown={(e) => {
            e.preventDefault();
            guard.current?.letIn();
            (document.activeElement as HTMLElement | null)?.blur();
            if (enter) enter();
            else frame.current?.focus();
          }}
        />
      )}
    </>
  );
}
interface ForeignPageProps {
  address: string;
  /** Grows with every loading. */
  again: number;
  reload: () => void;
  frame: RefObject<HTMLIFrameElement | null>;
  title: string;
  /** What it is called in a sentence. */
  thing?: string;
  /** The last picture of it, for when it can't be there. */
  picture?: string;
  inert?: boolean;
  onLoad?: () => void;
  /** Whether it is not there now, because of a key or because it was stopped. */
  away?: (is: boolean) => void;
  /** Somebody clicked into it. Without it, it simply gets the keyboard. */
  enter?: () => void;
  className: string;
}

const sign = { size: 20, strokeWidth: 1.75, className: "mx-auto mb-2 text-muted" } as const;

/** What stands in its place: how it looked last, and why it is not there. */
const Instead = ({
  picture,
  sign: icon,
  title,
  text,
  children,
}: {
  picture?: string;
  sign: ReactNode;
  title: string;
  text: string;
  children?: ReactNode;
}) => (
  <div className="relative grid size-full place-content-center overflow-hidden bg-wing p-4">
    {picture && <Shot name={picture} label="" className="absolute inset-0 size-full opacity-25" />}
    <div
      role="status"
      className="fade-in relative max-w-80 rounded-lg border border-rule bg-raised p-4 text-center text-text"
    >
      {icon}
      <p className="font-semibold text-pretty">{title}</p>
      <p className="mt-1 text-sm text-pretty text-muted">{text}</p>
      {children && <div className="mt-3">{children}</div>}
    </div>
  </div>
);
