import { type StarterShot, shotOf } from "../../lib/thingsShots";

/** The starter as it came with the app: a picture taken of the real one. */
function StarterPicture({ shot, className }: { shot: StarterShot; className: string }) {
  const down = `${shot.at[1] * 100}%`;
  return (
    <span
      className={`relative block overflow-hidden ring-1 ring-rule ring-inset ${className}`}
      aria-hidden="true"
    >
      {/* One moment of its film, cut where nothing is lost. */}
      <span
        className="absolute inset-x-0 block overflow-hidden"
        style={{ aspectRatio: shot.w / shot.h, top: down, transform: `translateY(-${down})` }}
      >
        <img
          src={shot.large}
          alt=""
          draggable={false}
          className={`absolute left-0 w-full max-w-none ${shot.frames > 1 ? "[image-rendering:pixelated]" : ""}`}
          style={{ height: `${shot.frames * 100}%`, top: `${-shot.still * 100}%` }}
        />
      </span>
    </span>
  );
}

/** What stands first, before anything was wished. Nothing for a starter without a picture. */
export function HowItCame({ starter }: { starter: string }) {
  const shot = shotOf(starter);
  if (!shot) return null;
  return (
    <div className="grid gap-2.5">
      <StarterPicture shot={shot} className="h-33 w-full rounded-lg" />
      <p className="text-pretty text-muted">
        <span className="font-medium text-text">How it came.</span> Every change gets a picture
        here, and you can go back to any of them.
      </p>
    </div>
  );
}
