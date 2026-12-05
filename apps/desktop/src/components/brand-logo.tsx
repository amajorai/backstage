import { Bot } from "lucide-react";
import claudeCode from "@/assets/logos/claude-code.svg";
import codex from "@/assets/logos/codex.svg";
import cursor from "@/assets/logos/cursor.svg";
import facebook from "@/assets/logos/facebook.svg";
import gemini from "@/assets/logos/gemini.svg";
import google from "@/assets/logos/google.svg";
import instagram from "@/assets/logos/instagram.svg";
import linkedin from "@/assets/logos/linkedin.svg";
import pinterest from "@/assets/logos/pinterest.svg";
import tiktok from "@/assets/logos/tiktok.svg";
import x from "@/assets/logos/x.svg";
import youtube from "@/assets/logos/youtube.svg";
import { cn } from "@/lib/utils";

// Other companies' logos, from svgl (svgl.app). They ship with the app, so
// showing one makes no network request. Where svgl has a light and a dark
// version (TikTok, X), this is the light one, for the white tile.
const LOGOS = {
  "claude-code": claudeCode,
  codex,
  cursor,
  facebook,
  gemini,
  google,
  instagram,
  linkedin,
  pinterest,
  tiktok,
  x,
  youtube,
} as const;

export type BrandName = keyof typeof LOGOS;

/**
 * A logo on a small white tile, like an app icon, so it keeps its own colours
 * in light and dark. With no `name` it shows a plain agent icon instead.
 */
export function BrandLogo({
  className,
  name,
}: {
  className?: string;
  name: BrandName | null;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
        name ? "bg-white" : "bg-muted text-muted-foreground",
        className
      )}
    >
      {name ? (
        // biome-ignore lint/performance/noImgElement: a small bundled SVG, in a Vite app with no image optimiser.
        <img
          alt=""
          className="size-[64%] object-contain"
          draggable={false}
          height={18}
          src={LOGOS[name]}
          width={18}
        />
      ) : (
        <Bot className="size-[58%]" />
      )}
    </span>
  );
}

const AGENT_BRANDS: [match: string, brand: BrandName][] = [
  ["claude", "claude-code"],
  ["codex", "codex"],
  ["cursor", "cursor"],
  ["gemini", "gemini"],
];

/** The logo for an agent, read from its name and the command that starts it. */
export function agentBrand(agent: {
  args?: string[];
  command?: string;
  name: string;
}): BrandName | null {
  const text = [agent.name, agent.command ?? "", ...(agent.args ?? [])]
    .join(" ")
    .toLowerCase();
  return AGENT_BRANDS.find(([match]) => text.includes(match))?.[1] ?? null;
}
