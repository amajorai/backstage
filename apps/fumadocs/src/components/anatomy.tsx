import { AnatomyShot } from "./anatomy-shot-later";

export interface AnatomyPoint {
  /** Left edge to the pin, in percent of the shot's width. */
  x: number;
  /** Top edge to the pin, in percent of the shot's height. */
  y: number;
  label: string;
  text?: string;
}

/**
 * A labelled screenshot of the real app: numbered pins on the shot, and a
 * key below that names each part. The light shot shows in the light theme
 * and the dark shot in the dark one, so the app matches the page around it.
 * A click on the shot opens it full screen (AnatomyShot).
 */
export function Anatomy({
  alt,
  dark,
  height,
  light,
  points,
  width,
}: {
  alt: string;
  dark: string;
  height: number;
  light: string;
  points: AnatomyPoint[];
  width: number;
}) {
  return (
    <figure className="bs-anatomy not-prose">
      <AnatomyShot
        alt={alt}
        dark={dark}
        height={height}
        light={light}
        width={width}
      >
        {points.map((point, i) => (
          <span
            aria-hidden="true"
            className="bs-anatomy-pin"
            key={point.label}
            style={{ left: `${point.x}%`, top: `${point.y}%` }}
          >
            {i + 1}
          </span>
        ))}
      </AnatomyShot>
      <ol className="bs-anatomy-key">
        {points.map((point, i) => (
          <li key={point.label}>
            <span aria-hidden="true" className="bs-anatomy-num">
              {i + 1}
            </span>
            <span>
              <strong>{point.label}</strong>
              {point.text ? ` ${point.text}` : null}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
