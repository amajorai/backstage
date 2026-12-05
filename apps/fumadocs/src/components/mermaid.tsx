"use client";

import { useTheme } from "next-themes";
import { useEffect, useId, useState } from "react";

type RenderState =
  | { status: "loading" }
  | { status: "ready"; svg: string }
  | { status: "error" };

// Mermaid keeps global configuration, so renders must not interleave when a
// page holds several diagrams.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Renders a Mermaid diagram. Write a ```mermaid code block in MDX (the
 * remarkMdxMermaid plugin turns it into this component) or use
 * `<Mermaid chart="..." />` directly. The mermaid library is only downloaded
 * on pages that render a diagram.
 */
export function Mermaid({ chart }: { chart: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { resolvedTheme } = useTheme();
  const [state, setState] = useState<RenderState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });

    exclusive(async () => {
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize({
        fontFamily: "inherit",
        securityLevel: "strict",
        startOnLoad: false,
        theme: resolvedTheme === "dark" ? "dark" : "neutral",
      });
      return mermaid.render(`mermaid-${id}`, chart.replaceAll("\\n", "\n"));
    })
      .then(({ svg }) => {
        if (!cancelled) {
          setState({ status: "ready", svg });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: "error" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [chart, id, resolvedTheme]);

  if (state.status === "ready") {
    return (
      <figure
        className="not-prose my-6 flex justify-center overflow-x-auto rounded-xl border bg-fd-card p-4 [&_svg]:h-auto [&_svg]:max-w-full"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid output rendered with securityLevel "strict"
        dangerouslySetInnerHTML={{ __html: state.svg }}
      />
    );
  }

  if (state.status === "error") {
    return (
      <div className="my-6">
        <p className="mb-2 text-fd-muted-foreground text-sm" role="alert">
          This diagram could not be drawn. Its source is shown below.
        </p>
        <pre className="overflow-x-auto rounded-xl border bg-fd-secondary/50 p-4 text-sm">
          <code>{chart}</code>
        </pre>
      </div>
    );
  }

  return (
    <output
      aria-label="Loading diagram"
      className="my-6 flex min-h-32 items-center justify-center rounded-xl border bg-fd-card text-fd-muted-foreground text-sm"
    >
      <span className="animate-pulse motion-reduce:animate-none">
        Drawing diagram...
      </span>
    </output>
  );
}
