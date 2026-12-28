import {
  Maximize,
  Monitor,
  MousePointer2,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button, IconButton } from "../ui";

/** A button with words where there is room, and only its sign where there is not. */
const Word = ({
  icon,
  text,
  words,
  quiet = true,
  tip,
  ...rest
}: {
  icon: ReactNode;
  text: string;
  words: boolean;
  quiet?: boolean;
  tip?: string;
  onClick: () => void;
  "aria-pressed"?: boolean;
}) =>
  words ? (
    <Button
      kind={quiet ? "quiet" : "plain"}
      data-tip={tip}
      className={quiet ? "font-normal aria-pressed:bg-switch aria-pressed:text-white" : ""}
      {...rest}
    >
      {icon}
      {text}
    </Button>
  ) : (
    <IconButton
      label={text}
      className={
        quiet
          ? "aria-pressed:bg-switch aria-pressed:text-white"
          : "bg-fill text-text hover:bg-fill-hover"
      }
      {...rest}
    >
      {icon}
    </IconButton>
  );

/** The name above the game, and the few things to do with it. */
export function Headline({
  name,
  hint,
  width,
  roomy,
  restart,
  point,
  pointing,
  sound,
  setSound,
  phone,
  setPhone,
  full,
  send,
  column,
}: HeadlineProps) {
  const icon = { size: 16, strokeWidth: 1.75 } as const;
  const words = roomy && width >= 900;
  return (
    <div className={`flex items-center gap-1 ${roomy ? "h-16 px-6" : "h-12 px-4"}`}>
      <h1 className="min-w-0 truncate font-pixel text-3xl" data-tip={name}>
        {name}
      </h1>
      {/* The name comes before what is only nice to know. */}
      <p
        role="status"
        className="min-w-0 flex-[1_1_0] truncate px-3 text-muted"
        data-tip={hint && hint.length > 44 ? hint : undefined}
      >
        {width >= 520 && hint}
      </p>
      {restart && (
        <Word icon={<RotateCcw {...icon} />} text="Restart" words={words} onClick={restart} />
      )}
      {point && (
        <Word
          icon={<MousePointer2 {...icon} />}
          text={pointing ? "Click a part of it" : "Point at something"}
          tip="Click a part of it, then say what should change"
          words={words}
          aria-pressed={pointing}
          onClick={point}
        />
      )}
      {sound !== null && (
        <IconButton
          label={sound ? "Turn the sound off" : "Turn the sound on"}
          onClick={() => setSound(!sound)}
        >
          {sound ? <Volume2 {...icon} /> : <VolumeX {...icon} />}
        </IconButton>
      )}
      {setPhone && (
        <IconButton
          label={phone ? "Show it as wide as here" : "Show it as on a phone"}
          aria-pressed={phone}
          onClick={() => setPhone(!phone)}
        >
          {phone ? <Monitor {...icon} /> : <Smartphone {...icon} />}
        </IconButton>
      )}
      {full && (
        <IconButton label="Full screen" onClick={full}>
          <Maximize {...icon} />
        </IconButton>
      )}
      {send && (
        <span className="ml-1">
          <Word
            icon={<Send {...icon} />}
            text="Send to a friend"
            words={words}
            quiet={false}
            onClick={send}
          />
        </span>
      )}
      {column && (
        <IconButton
          label={column.open ? "Close the controls" : "Change it"}
          aria-expanded={column.open}
          onClick={column.toggle}
          className="ml-1 bg-fill hover:bg-fill-hover"
        >
          {column.open ? <X {...icon} /> : <SlidersHorizontal {...icon} />}
        </IconButton>
      )}
    </div>
  );
}
interface HeadlineProps {
  name: string;
  hint: string | null;
  /** Of the place it stands in. */
  width: number;
  roomy: boolean;
  /** Each of these is null where there is nothing to do it with. */
  restart: (() => void) | null;
  point: (() => void) | null;
  pointing: boolean;
  sound: boolean | null;
  setSound: (on: boolean) => void;
  phone: boolean;
  setPhone: ((on: boolean) => void) | null;
  full: (() => void) | null;
  send: (() => void) | null;
  /** In a small window the column can be closed. Null where it always stands. */
  column: { open: boolean; toggle: () => void } | null;
}
