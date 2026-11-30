"use client";

import { Eraser, Eye, EyeOff } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { click as playClick } from "@/lib/sounds";

// ─── Act III: the poster ──────────────────────────────────────────────
const LAYERS = [
  { id: "title", name: "Title" },
  { id: "badge", name: "Sticker" },
  { id: "subject", name: "Subject" },
  { id: "back", name: "Backdrop" },
] as const;

type LayerId = (typeof LAYERS)[number]["id"];

const EXPORTS = ["PNG", "JPEG", "WebP", "GIF", "APNG"];

export function PosterDemo() {
  const [selected, setSelected] = useState<LayerId>("subject");
  const [hidden, setHidden] = useState<Partial<Record<LayerId, boolean>>>({});
  const [apart, setApart] = useState(42);
  const [cut, setCut] = useState(false);

  const layerProps = (id: LayerId, z: number) => ({
    "aria-label": `Select the ${LAYERS.find((l) => l.id === id)?.name ?? id} layer`,
    "data-hidden": hidden[id] ? "" : undefined,
    "data-selected": selected === id ? "" : undefined,
    onClick: () => setSelected(id),
    style: { "--z": z } as CSSProperties,
    tabIndex: -1,
    type: "button" as const,
  });

  return (
    <div className="bs-demo bs-poster-demo">
      <div className="bs-poster-stage">
        <div
          className="bs-poster"
          style={{ "--x": (apart / 100).toFixed(2) } as CSSProperties}
        >
          <button
            className="bs-layer bs-layer-back"
            {...layerProps("back", 0)}
          />
          <button
            className="bs-layer bs-layer-subject"
            data-cut={cut ? "" : undefined}
            {...layerProps("subject", 1)}
          >
            <span className="bs-photo-room" />
            <span className="bs-scan" />
            <svg
              aria-hidden="true"
              preserveAspectRatio="xMidYMax meet"
              viewBox="0 0 100 120"
            >
              <path d="M6 121c0-27 17-41 44-41s44 14 44 41z" fill="#15324a" />
              <path d="M40 66h20v17c0 7-20 7-20 0z" fill="#d1906f" />
              <ellipse cx="50" cy="46" fill="#eab08c" rx="21" ry="25" />
              <path
                d="M28 46c-3-23 11-34 23-34 14 0 25 10 21 34-3-11-9-17-21-18-10 0-16 6-23 18z"
                fill="#2a1714"
              />
              <circle cx="42" cy="49" fill="#2a1714" r="2.3" />
              <circle cx="58" cy="49" fill="#2a1714" r="2.3" />
              <path
                d="M42 59q8 7 16 0"
                fill="none"
                stroke="#2a1714"
                strokeLinecap="round"
                strokeWidth="2.6"
              />
            </svg>
          </button>
          <button
            className="bs-layer bs-layer-badge bs-label"
            {...layerProps("badge", 2)}
          >
            Live
          </button>
          <button
            className="bs-layer bs-layer-title bs-display"
            {...layerProps("title", 3)}
          >
            Opening
            <span>night</span>
          </button>
        </div>
        <div className="bs-poster-foot bs-label">
          {EXPORTS.map((format) => (
            <span key={format}>{format}</span>
          ))}
        </div>
      </div>

      <div className="bs-layers">
        <div className="bs-field">
          <span className="bs-label">Layers</span>
          <ul className="bs-layer-list">
            {LAYERS.map((layer) => (
              <li
                className="bs-layer-row"
                data-hidden={hidden[layer.id] ? "" : undefined}
                data-selected={selected === layer.id ? "" : undefined}
                key={layer.id}
              >
                <button
                  aria-label={`${hidden[layer.id] ? "Show" : "Hide"} ${layer.name}`}
                  className="bs-layer-eye"
                  onClick={() => {
                    playClick();
                    setHidden({ ...hidden, [layer.id]: !hidden[layer.id] });
                  }}
                  type="button"
                >
                  {hidden[layer.id] ? (
                    <EyeOff aria-hidden="true" size={14} />
                  ) : (
                    <Eye aria-hidden="true" size={14} />
                  )}
                </button>
                <button
                  className="bs-layer-pick"
                  onClick={() => setSelected(layer.id)}
                  type="button"
                >
                  {layer.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <label className="bs-field">
          <span className="bs-label">Pull apart</span>
          <input
            className="bs-range"
            max={100}
            min={0}
            onChange={(e) => setApart(Number(e.target.value))}
            type="range"
            value={apart}
          />
        </label>
        <button
          aria-pressed={cut}
          className="bs-chip"
          onClick={() => {
            playClick();
            setSelected("subject");
            setCut(!cut);
          }}
          style={{ borderRadius: 10, justifyContent: "flex-start" }}
          type="button"
        >
          <Eraser aria-hidden="true" size={14} />
          {cut ? "Undo cutout" : "Cut out subject"}
        </button>
      </div>
    </div>
  );
}
