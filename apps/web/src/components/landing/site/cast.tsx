"use client";

// The Backstage cast: four characters drawn from the app's own parts (the
// record button, a clapperboard, a picture frame and an agent), plus the
// small props they carry. Flat shapes, ink limbs and faces whose eyes follow
// the pointer. Every drawing is decoration, so screen readers skip it.

import { clsx } from "clsx";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import "./cast.css";
import { click as playClick } from "@/lib/sounds";
import { PROPS } from "./cast-props";

const INK = "var(--c-ink)";
// Limbs and handles stand on the page, so they flip with the theme.
const LIMB = "var(--cast-limb)";

/** Two eyes, a smile and cheeks, centred on (x, y). */
function Face({
  closed,
  x,
  y,
}: {
  /** Happy closed eyes instead of open ones. */
  closed?: boolean;
  x: number;
  y: number;
}) {
  return (
    <g>
      <circle cx={x - 19} cy={y + 7} fill="#fff" opacity="0.32" r="4.5" />
      <circle cx={x + 19} cy={y + 7} fill="#fff" opacity="0.32" r="4.5" />
      {closed ? (
        <g fill="none" stroke={INK} strokeLinecap="round" strokeWidth="3.4">
          <path d={`M${x - 17} ${y - 2} q5 -6 10 0`} />
          <path d={`M${x + 7} ${y - 2} q5 -6 10 0`} />
        </g>
      ) : (
        <g className="cast-blink">
          <g className="cast-look">
            <ellipse cx={x - 12} cy={y - 3} fill={INK} rx="4.3" ry="5.7" />
            <ellipse cx={x + 12} cy={y - 3} fill={INK} rx="4.3" ry="5.7" />
            <circle cx={x - 10.6} cy={y - 5.4} fill="#fff" r="1.5" />
            <circle cx={x + 13.4} cy={y - 5.4} fill="#fff" r="1.5" />
          </g>
        </g>
      )}
      <path
        d={`M${x - 8} ${y + 7} q8 8 16 0`}
        fill="none"
        stroke={INK}
        strokeLinecap="round"
        strokeWidth="3.4"
      />
    </g>
  );
}

/** Two legs from the hips down, with shoes in the given colour. */
function Legs({ hipY, shoe }: { hipY: number; shoe: string }) {
  return (
    <g>
      <path
        d={`M46 ${hipY} q-2 14 -6 24 M74 ${hipY} q3 13 7 23`}
        fill="none"
        stroke={LIMB}
        strokeLinecap="round"
        strokeWidth="5"
      />
      <ellipse cx="35" cy={hipY + 26} fill={shoe} rx="9" ry="5.5" />
      <ellipse cx="86" cy={hipY + 25} fill={shoe} rx="9" ry="5.5" />
    </g>
  );
}

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg aria-hidden="true" className="cast-svg" viewBox="0 0 120 150">
      {children}
    </svg>
  );
}

/** Rec: the record button, waving. */
export function Rec() {
  return (
    <Svg>
      <path
        d="M101 66 q16 -8 13 -26"
        fill="none"
        stroke={LIMB}
        strokeLinecap="round"
        strokeWidth="5"
      />
      <Legs hipY={104} shoe="var(--c-yellow)" />
      <circle cx="60" cy="62" fill="var(--c-red)" r="45" />
      <ellipse
        cx="40"
        cy="38"
        fill="#fff"
        opacity="0.26"
        rx="14"
        ry="8"
        transform="rotate(-35 40 38)"
      />
      <Face x={60} y={66} />
    </Svg>
  );
}

/** Clip: a clapperboard, ready to call the take. */
export function Clip() {
  return (
    <Svg>
      <Legs hipY={114} shoe="var(--c-blue)" />
      <rect
        fill="var(--c-yellow)"
        height="66"
        rx="15"
        width="88"
        x="16"
        y="52"
      />
      <g transform="rotate(-16 18 48)">
        <rect fill={INK} height="21" rx="6" width="90" x="15" y="29" />
        <path
          d="M30 29h12l-9 21H21zM56 29h12l-9 21H47zM82 29h12l-9 21H73z"
          fill="var(--c-yellow)"
        />
      </g>
      <Face x={60} y={86} />
    </Svg>
  );
}

/** Frame: a picture frame with the sun in the corner. */
export function Frame() {
  return (
    <Svg>
      <Legs hipY={112} shoe="var(--c-red)" />
      <g transform="rotate(-8 60 66)">
        <rect
          fill="var(--c-blue)"
          height="90"
          rx="22"
          width="90"
          x="15"
          y="22"
        />
        <rect fill="#9cc8ff" height="68" rx="13" width="68" x="26" y="33" />
        <circle cx="82" cy="47" fill="var(--c-yellow)" r="7" />
      </g>
      <Face x={58} y={70} />
    </Svg>
  );
}

/** Bot: the agent, a cloud with an antenna. */
export function Bot() {
  return (
    <Svg>
      <path
        d="M60 26V10"
        stroke={LIMB}
        strokeLinecap="round"
        strokeWidth="4.5"
      />
      <circle cx="60" cy="9" fill="var(--c-pink)" r="7" />
      <Legs hipY={108} shoe="var(--c-violet)" />
      <g fill="var(--c-green)">
        <circle cx="36" cy="70" r="25" />
        <circle cx="84" cy="70" r="25" />
        <circle cx="60" cy="52" r="28" />
        <circle cx="60" cy="84" r="27" />
      </g>
      <Face closed x={60} y={72} />
    </Svg>
  );
}

const CHARACTERS = { bot: Bot, clip: Clip, frame: Frame, rec: Rec };

export type CastName = keyof typeof CHARACTERS;
export type PropName = keyof typeof PROPS;

/** One character. Press it and it hops. */
export function Character({
  className,
  name,
  style,
}: {
  className?: string;
  name: CastName;
  style?: CSSProperties;
}) {
  const Drawing = CHARACTERS[name];
  const [hops, setHops] = useState(0);
  // Alternate the hop name each press so the animation restarts every time.
  let hop: "a" | "b" | undefined;
  if (hops > 0) {
    hop = hops % 2 ? "a" : "b";
  }

  return (
    <span
      aria-hidden="true"
      className={clsx("cast", `cast-${name}`, className)}
      data-hop={hop}
      onPointerDown={() => {
        playClick();
        setHops((n) => n + 1);
      }}
      style={style}
    >
      <Drawing />
    </span>
  );
}

/** One floating prop. */
export function Prop({
  className,
  name,
  style,
}: {
  className?: string;
  name: PropName;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden="true"
      className={clsx("cast-prop", className)}
      style={style}
    >
      <svg aria-hidden="true" viewBox="0 0 60 60">
        {PROPS[name]}
      </svg>
    </span>
  );
}

/** A cast member or prop placed by percent inside a scene. */
export interface Placement {
  /** Animation delay in seconds, so the scene does not bob in step. */
  delay?: number;
  name: CastName | PropName;
  /** Turn, in degrees. */
  rot?: number;
  /** Width, as a CSS length. */
  size: string;
  x: number;
  y: number;
}

/** A scene of placed characters and props. */
export function Scene({
  className,
  items,
}: {
  className?: string;
  items: Placement[];
}) {
  return (
    <div aria-hidden="true" className={clsx("cast-scene", className)}>
      {items.map((item) => {
        const style = {
          "--x": `${item.x}%`,
          "--y": `${item.y}%`,
          "--s": item.size,
          "--r": `${item.rot ?? 0}deg`,
          "--delay": `${item.delay ?? 0}s`,
        } as CSSProperties;
        const key = `${item.name}-${item.x}-${item.y}`;
        return item.name in CHARACTERS ? (
          <Character
            className={clsx("cast-placed", `cast-is-${item.name}`)}
            key={key}
            name={item.name as CastName}
            style={style}
          />
        ) : (
          <Prop
            className={clsx("cast-placed", `cast-is-${item.name}`)}
            key={key}
            name={item.name as PropName}
            style={style}
          />
        );
      })}
    </div>
  );
}

/**
 * Lets every face inside follow the pointer. Sets --lx and --ly, from -1 to
 * 1, on the wrapper; the eyes read them in CSS.
 */
export function Watching({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const x = (event.clientX / window.innerWidth) * 2 - 1;
        const y = (event.clientY / window.innerHeight) * 2 - 1;
        node.style.setProperty("--lx", x.toFixed(3));
        node.style.setProperty("--ly", y.toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <div className={className} ref={ref}>
      {children}
    </div>
  );
}
