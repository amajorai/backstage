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
      <div className="bs-anatomy-shot">
        {/* biome-ignore lint/performance/noImgElement: a static screenshot in /public, sized by its own width and height */}
        <img
          alt={alt}
          className="dark:hidden"
          height={height}
          loading="lazy"
          src={light}
          width={width}
        />
        {/* biome-ignore lint/performance/noImgElement: as above */}
        <img
          alt={alt}
          className="hidden dark:block"
          height={height}
          loading="lazy"
          src={dark}
          width={width}
        />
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
      </div>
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
