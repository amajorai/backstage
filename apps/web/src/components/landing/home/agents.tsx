"use client";

import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import "./agents.css";
import { click as playClick } from "@/lib/sounds";
import { DOCS_URL } from "../content";
import { type LogoFile, LogoImage, McpLogo } from "../site/logos";
import { DrawCheck } from "../site/motion";
import { useInView } from "../site/use-in-view";
import { usePrefersReducedMotion } from "../site/use-media-query";
import { AppWindow } from "./app-window";
import { Feature } from "./feature";

const ASK =
  "Tidy up my last take: trim the dead air at the start, add zooms on my clicks and export it in 1080p. Then make a thumbnail.";

/** What the agent does, as [step, detail]. */
const STEPS = [
  ["Opened Launch demo", "0:58"],
  ["Trimmed the start", "4.2 s cut"],
  ["Added zooms from your clicks", "6 zooms"],
  ["Exported launch-demo.mp4", "1080p"],
  ["Made a thumbnail from the best frame", "1280 x 720"],
] as const;

function stepState(index: number, done: number) {
  if (index < done) {
    return "done";
  }
  return index === done ? "run" : "wait";
}

/** An agent run that ticks through its steps once it scrolls into view. */
function AgentRun() {
  const { ref, inView } = useInView<HTMLDivElement>({ threshold: 0.45 });
  const reduced = usePrefersReducedMotion();
  const [done, setDone] = useState(0);
  const finished = done > STEPS.length;

  useEffect(() => {
    if (!inView || finished) {
      return;
    }
    if (reduced) {
      setDone(STEPS.length + 1);
      return;
    }
    const id = window.setTimeout(
      () => setDone((d) => d + 1),
      // One step lasts one shimmer sweep (--shimmer-dur in agents.css).
      done === 0 ? 900 : 1200
    );
    return () => window.clearTimeout(id);
  }, [inView, done, finished, reduced]);

  return (
    <AppWindow
      bar={
        <>
          <b>Assistant</b>
          <span className="bh-app-spacer" />
          <span className="bh-ag-who">
            {/* Claude Code's own mark, from svgl. */}
            <LogoImage lazy name="claude-code" size={16} />
            Claude Code
          </span>
        </>
      }
      className="bh-ag"
      ref={ref}
    >
      <div className="bh-ag-body">
        <p className="bh-ag-ask">{ASK}</p>
        <ol className="bh-ag-steps">
          {STEPS.map(([label, detail], i) => {
            const state = stepState(i, done);
            return (
              <li data-state={state} key={label}>
                <span className="bh-ag-mark">
                  <DrawCheck
                    checked={state === "done"}
                    size={12}
                    strokeWidth={3}
                  />
                </span>
                {/* transitions.dev thinking state: the step at work shimmers. */}
                <span
                  className={
                    state === "run" ? "bh-ag-label t-shimmer" : "bh-ag-label"
                  }
                  data-text={label}
                >
                  {label}
                </span>
                <span className="bh-ag-detail">{detail}</span>
              </li>
            );
          })}
        </ol>
        <div className="bh-ag-result" data-show={finished ? "" : undefined}>
          <span aria-hidden="true" className="bh-ag-tile bh-ag-video">
            <i />
          </span>
          <span aria-hidden="true" className="bh-sign bh-ag-tile bh-ag-thumb">
            Launch day
          </span>
          <p>Done. The video and the thumbnail are in your gallery.</p>
        </div>
      </div>
      <div className="bh-ag-foot">
        <span className="bh-app-pill">Ask for anything in the project</span>
        <button
          aria-label="Run it again"
          className="bh-ag-again"
          disabled={!finished}
          onClick={() => {
            playClick();
            setDone(0);
          }}
          type="button"
        >
          <RotateCcw aria-hidden="true" size={14} />
        </button>
      </div>
    </AppWindow>
  );
}

// The agents that can connect today, each with its own logo.
const WORKS_WITH: [name: string, logo: LogoFile][] = [
  ["Claude Code", "claude-code"],
  ["Claude Agent SDK", "claude"],
  ["Ryu", "ryu"],
];

function WorksWith() {
  return (
    <div className="bh-ag-with">
      <p>Works with</p>
      <ul>
        {WORKS_WITH.map(([name, logo]) => (
          <li key={name}>
            <span className="bh-ag-logo">
              <LogoImage lazy name={logo} size={16} />
            </span>
            {name}
          </li>
        ))}
        <li className="bh-ag-over">
          <McpLogo size={15} />
          over a local MCP bridge
        </li>
      </ul>
    </div>
  );
}

export function AgentsSection() {
  return (
    <Feature
      cast="bot"
      demo={<AgentRun />}
      extra={<WorksWith />}
      eyebrow="Agents"
      flip
      guide={{
        href: `${DOCS_URL}/docs/agents/overview`,
        label: "Read the agents guide",
      }}
      id="agents"
      lead="Claude Code, the Claude Agent SDK and Ryu connect to Backstage on your own machine and get the same tools you have. Ask for the boring parts in plain words."
      number="04"
      points={[
        "A local connection, protected by a token",
        "Recording, editing, image editing and export as tools",
        "Your own AI key, with no credits meter",
      ]}
      tint="var(--c-green)"
      title="Hand the busywork to an agent."
    />
  );
}
