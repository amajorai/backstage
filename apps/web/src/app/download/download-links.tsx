"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { PRICE } from "@/components/landing/content";
import { CurtainMark } from "@/components/landing/kit";
import { click as playClick, download as playDownload } from "@/lib/sounds";

export interface DoorFile {
  /** What the file is, in plain words. */
  kind: string;
  name: string;
  size: number;
  url: string;
}

export interface DoorPlatform {
  files: DoorFile[];
  id: "windows" | "macos" | "linux";
  label: string;
  requirement: string;
}

const ICONS: Record<DoorPlatform["id"], ReactNode> = {
  windows: (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24">
      <path d="M0 0h11.377v11.372H0zm12.623 0H24v11.372H12.623zM0 12.623h11.377V24H0zm12.623 0H24V24H12.623z" />
    </svg>
  ),
  macos: (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.054 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  ),
  // A penguin drawn for this page: body, with the belly and eyes cut out.
  linux: (
    <svg
      aria-hidden="true"
      fill="currentColor"
      fillRule="evenodd"
      viewBox="0 0 24 24"
    >
      <path d="M12 1.5c-2.3 0-3.8 1.8-3.8 4.2 0 1.6.2 2.6-.8 4.2-1.5 2.4-3.4 4.9-3.4 7.8 0 .9.3 1.7.9 2.2-1 .5-1.5 1.1-1.5 1.7 0 .5.5.9 1.2.9h14.8c.7 0 1.2-.4 1.2-.9 0-.6-.5-1.2-1.5-1.7.6-.5.9-1.3.9-2.2 0-2.9-1.9-5.4-3.4-7.8-1-1.6-.8-2.6-.8-4.2 0-2.4-1.5-4.2-3.8-4.2zM10.5 5a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8zm3 0a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8zM12 10.2c1.9 0 3.7 3.3 3.7 6.6 0 2.3-1.5 3.7-3.7 3.7s-3.7-1.4-3.7-3.7c0-3.3 1.8-6.6 3.7-6.6z" />
    </svg>
  ),
};

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Phones get no door picked for them: there is no mobile build.
const PHONE = /android|iphone|ipad|ipod/;

function detectPlatform(): DoorPlatform["id"] | null {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const agent = navigator.userAgent.toLowerCase();
  if (PHONE.test(agent)) {
    return null;
  }
  const platform = (
    nav.userAgentData?.platform ??
    navigator.platform ??
    ""
  ).toLowerCase();
  if (platform.includes("win")) {
    return "windows";
  }
  if (platform.includes("mac")) {
    return "macos";
  }
  if (platform.includes("linux") || agent.includes("linux")) {
    return "linux";
  }
  return null;
}

function DownloadGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="sd-file-glyph"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
    </svg>
  );
}

/** One door in the alley wall. It swings in when hovered, focused or lit. */
function Door({
  githubUrl,
  platform,
  yours,
}: {
  githubUrl: string;
  platform: DoorPlatform;
  yours: boolean;
}) {
  const first = platform.files[0];
  const leaf = (
    <>
      <span className="sd-pane">{ICONS[platform.id]}</span>
      <span className="sd-plaque bs-label">{platform.label}</span>
      <span className="sd-panel" />
      <span className="sd-knob" />
      <span className="sd-kick" />
    </>
  );

  return (
    <div
      className="sd-door"
      data-locked={first ? undefined : ""}
      data-yours={yours ? "" : undefined}
    >
      <span className="sd-tag bs-label">{yours ? "Your door" : ""}</span>
      <span aria-hidden="true" className="sd-lamp" />
      <div className="sd-opening">
        <span aria-hidden="true" className="sd-inside">
          <CurtainMark fold size={64} />
        </span>
        {first ? (
          <a
            aria-label={`Download Backstage for ${platform.label}: ${first.kind}, ${megabytes(first.size)}`}
            className="sd-leaf"
            href={first.url}
            onClick={playDownload}
          >
            {leaf}
          </a>
        ) : (
          <a
            aria-label={`Backstage for ${platform.label} is not in this release. Open the releases page.`}
            className="sd-leaf"
            href={`${githubUrl}/releases`}
            onClick={playClick}
            rel="noopener"
            target="_blank"
          >
            {leaf}
          </a>
        )}
      </div>
      <span aria-hidden="true" className="sd-step" />
    </div>
  );
}

const STEPS = [
  {
    title: "Walk in",
    body: "Run the file you downloaded and open Backstage. The app is free to use.",
  },
  {
    title: "Make something",
    body: "Record a take, cut it, design the poster, or hand a job to the crew.",
  },
  {
    title: "Keep it for good",
    body: `Look around for as long as you like. A ticket is $${PRICE} once, and it is yours to keep.`,
  },
] as const;

export function StageDoor({
  githubUrl,
  platforms,
  released,
  version,
}: {
  githubUrl: string;
  platforms: DoorPlatform[];
  released: string;
  version: string;
}) {
  const [yours, setYours] = useState<DoorPlatform["id"] | null>(null);
  const hasRelease = platforms.some((platform) => platform.files.length > 0);

  useEffect(() => {
    setYours(detectPlatform());
  }, []);

  return (
    <>
      <section className="sd-alley bs-on-stage">
        <div aria-hidden="true" className="sd-wall" />
        <div className="sd-head">
          <span className="bs-label sd-kicker">Stage door</span>
          <h1 className="bs-display">
            Come in through the <em>stage door.</em>
          </h1>
          <p className="bs-lead">
            {hasRelease
              ? `Backstage ${version} is free to download and open source. Pick the door for your machine.`
              : "We couldn't reach GitHub for the latest build just now. Every door leads to the releases page instead."}
          </p>
        </div>
        <div className="sd-doors">
          {platforms.map((platform) => (
            <Door
              githubUrl={githubUrl}
              key={platform.id}
              platform={platform}
              yours={yours === platform.id}
            />
          ))}
        </div>
        <div aria-hidden="true" className="sd-ground" />
      </section>

      <section className="sd-sheets">
        <div className="bs-wrap">
          <div className="sd-sheets-head">
            <span className="bs-label sd-kicker">Call sheet</span>
            <p>
              {hasRelease && released
                ? `${version}, released ${released}`
                : "Every file in the release"}
            </p>
          </div>
          <div className="sd-sheet-grid">
            {platforms.map((platform) => (
              <div
                className="sd-sheet"
                data-yours={yours === platform.id ? "" : undefined}
                key={platform.id}
              >
                <div className="sd-sheet-top">
                  <span className="sd-sheet-icon">{ICONS[platform.id]}</span>
                  <div>
                    <h2 className="bs-display">{platform.label}</h2>
                    <p>{platform.requirement}</p>
                  </div>
                </div>
                {platform.files.length > 0 ? (
                  <ul className="sd-files">
                    {platform.files.map((file) => (
                      <li key={file.url}>
                        <a href={file.url} onClick={playDownload}>
                          <span className="sd-file-kind">{file.kind}</span>
                          <span aria-hidden="true" className="sd-file-dots" />
                          <span className="sd-file-size">
                            {megabytes(file.size)}
                          </span>
                          <DownloadGlyph />
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sd-sheet-none">Not in this release.</p>
                )}
              </div>
            ))}
          </div>
          <p className="sd-note">
            Signatures, checksums and every earlier build are on{" "}
            <a
              href={`${githubUrl}/releases`}
              onClick={playClick}
              rel="noopener"
              target="_blank"
            >
              GitHub releases
            </a>
            .
          </p>
        </div>
      </section>

      <section className="sd-first">
        <div className="bs-wrap">
          <div className="sd-first-head">
            <span className="bs-label sd-kicker">First night</span>
            <h2 className="bs-display">
              Three steps to <em>your first show.</em>
            </h2>
          </div>
          <ol className="sd-steps">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span aria-hidden="true" className="bs-display sd-step-no">
                  {index + 1}
                </span>
                <h3 className="bs-display">{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
          <div className="sd-first-cta">
            <Link
              className="bs-btn bs-btn-primary bs-btn-lg"
              href="/#tickets"
              onClick={playClick}
            >
              Get your ticket · ${PRICE}
            </Link>
            <Link
              className="bs-btn bs-btn-ghost bs-btn-lg"
              href="/"
              onClick={playClick}
            >
              See the whole show
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
