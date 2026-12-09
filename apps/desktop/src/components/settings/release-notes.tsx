// The notes of a GitHub release, cut down to what the update row shows:
// headings, list items and plain lines, without links and commit refs.

// Strip a trailing commit reference like " ([8d12463](https://…/commit/…))".
const COMMIT_REF_RE = /\s*\(\[[0-9a-f]{6,40}\]\([^)]*\)\)\s*$/i;
// Reduce a markdown link "[text](url)" down to just its text.
const MD_LINK_RE = /\[([^\]]+)\]\([^)]*\)/g;
const HEADING_PREFIX_RE = /^#+\s*/;
const META_LINE_RE = /^\*\*(Full Changelog|All Commits)\*\*/i;
const DOWNLOADS_HEADING_RE = /^##\s+Downloads/i;

function cleanReleaseLine(text: string): string {
  return text
    .replace(COMMIT_REF_RE, "")
    .replace(MD_LINK_RE, "$1")
    .replaceAll("**", "")
    .trim();
}

interface ReleaseLine {
  kind: "h2" | "h3" | "li" | "p";
  text: string;
}

function parseReleaseNotes(body: string): ReleaseLine[] {
  const lines: ReleaseLine[] = [];
  for (const raw of body.split("\n")) {
    const trimmed = raw.trim();
    // The generated changelog ends with a Downloads table that is noise in-app.
    if (DOWNLOADS_HEADING_RE.test(trimmed)) {
      break;
    }
    if (!trimmed || META_LINE_RE.test(trimmed)) {
      continue;
    }
    if (trimmed.startsWith("### ")) {
      lines.push({ kind: "h3", text: cleanReleaseLine(trimmed.slice(4)) });
    } else if (trimmed.startsWith("## ")) {
      lines.push({ kind: "h2", text: cleanReleaseLine(trimmed.slice(3)) });
    } else if (trimmed.startsWith("#")) {
      lines.push({
        kind: "h2",
        text: cleanReleaseLine(trimmed.replace(HEADING_PREFIX_RE, "")),
      });
    } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      lines.push({ kind: "li", text: cleanReleaseLine(trimmed.slice(2)) });
    } else {
      lines.push({ kind: "p", text: cleanReleaseLine(trimmed) });
    }
  }
  return lines.filter((l) => l.text.length > 0);
}

export function ReleaseNotes({ body }: { body: string }) {
  const lines = parseReleaseNotes(body);
  if (lines.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto rounded-md bg-background/60 p-3 text-xs">
      {lines.map((line, i) => {
        // Notes are static once rendered, so index keys are safe here.
        const key = `${i}-${line.kind}`;
        if (line.kind === "h2") {
          return (
            <p className="font-semibold text-sm" key={key}>
              {line.text}
            </p>
          );
        }
        if (line.kind === "h3") {
          return (
            <p className="pt-1 font-medium text-muted-foreground" key={key}>
              {line.text}
            </p>
          );
        }
        if (line.kind === "li") {
          return (
            <div className="flex gap-1.5" key={key}>
              <span className="text-muted-foreground">•</span>
              <span>{line.text}</span>
            </div>
          );
        }
        return (
          <p className="text-muted-foreground" key={key}>
            {line.text}
          </p>
        );
      })}
    </div>
  );
}
