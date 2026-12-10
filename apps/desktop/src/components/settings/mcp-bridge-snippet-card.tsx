import { Button } from "@repo/ui/button";
import { Check, Copy, KeyRound } from "lucide-react";
import type { ConnectSnippet, SnippetId } from "@/lib/mcp-bridge-snippets";
import { click as playClick } from "@/lib/sounds";

interface SnippetCardProps {
  copiedKey: string | null;
  onCopy: (snippetId: SnippetId, withToken: boolean) => void;
  snippet: ConnectSnippet;
}

/** One "connect an agent" recipe with copy buttons, with and without the token. */
export function SnippetCard({ snippet, copiedKey, onCopy }: SnippetCardProps) {
  const plainKey = `${snippet.id}:plain`;
  const tokenKey = `${snippet.id}:token`;
  return (
    <article className="space-y-2 rounded-xl bg-[var(--bs-glass-solid)] px-4 py-3">
      <h4 className="font-medium text-sm">{snippet.title}</h4>
      <pre className="overflow-x-auto rounded-lg bg-[var(--bs-floor)] px-3 py-2 font-sans text-xs">
        {snippet.code}
      </pre>
      <p className="text-muted-foreground text-xs leading-snug">
        {snippet.note}
      </p>
      <div className="flex items-center gap-2">
        <Button
          onClick={() => {
            playClick();
            onCopy(snippet.id, false);
          }}
          size="xs"
          variant="ghost"
        >
          {copiedKey === plainKey ? (
            <Check className="size-3.5" />
          ) : (
            <Copy className="size-3.5" />
          )}
          {copiedKey === plainKey ? "Copied" : "Copy"}
        </Button>
        <Button
          onClick={() => {
            playClick();
            onCopy(snippet.id, true);
          }}
          size="xs"
          variant="ghost"
        >
          {copiedKey === tokenKey ? (
            <Check className="size-3.5" />
          ) : (
            <KeyRound className="size-3.5" />
          )}
          {copiedKey === tokenKey ? "Copied" : "Copy with token"}
        </Button>
      </div>
    </article>
  );
}
