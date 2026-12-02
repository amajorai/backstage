import {
  IconEye as Eye,
  IconFileCode as FileCode2,
  IconFilePlus as FilePlus,
  IconFolderSearch as FolderSearch,
  IconGitBranch as GitBranch,
  IconGlobe as Globe,
  IconChecklist as ListTodo,
  IconLogout as LogOut,
  IconSearch as Search,
  IconSparkles as Sparkles,
  IconTerminal2 as Terminal,
  IconCircleX as XCircle,
} from "@tabler/icons-react";
import type React from "react";
import { isAwaitingOutput } from "../utils/format-tool";

export type ToolVariant = "simple" | "collapsible";

export type ToolMeta = {
  icon: React.ComponentType<{ className?: string }>;
  title: (part: any) => string;
  subtitle?: (part: any) => string;
  variant: ToolVariant;
};

function getDisplayPath(filePath: string): string {
  if (!filePath) return "";
  const prefixes = [
    "/project/sandbox/repo/",
    "/project/sandbox/",
    "/project/",
    "/workspace/",
  ];
  for (const prefix of prefixes) {
    if (filePath.startsWith(prefix)) return filePath.slice(prefix.length);
  }
  const worktreeMatch = filePath.match(
    /\.21st\/worktrees\/[^/]+\/[^/]+\/(.+)$/
  );
  if (worktreeMatch) return worktreeMatch[1]!;
  if (filePath.startsWith("/")) {
    const parts = filePath.split("/");
    const rootIndicators = ["apps", "packages", "src", "lib", "components"];
    const rootIndex = parts.findIndex((p) => rootIndicators.includes(p));
    if (rootIndex > 0) return parts.slice(rootIndex).join("/");
  }
  return filePath;
}

/** Title that reads `pending` while the tool runs and `done` afterwards. */
function byState(pending: string, done: string): ToolMeta["title"] {
  return (part) => (isAwaitingOutput(part) ? pending : done);
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

/** Last path segment of the part's `file_path` input. */
function inputFileName(part: any): string {
  const filePath: string = part.input?.file_path || "";
  if (!filePath) return "";
  return filePath.split("/").pop() || "";
}

/** One-line command with home paths shortened, as shown in tool rows. */
function commandSummary(command: string): string {
  if (!command) return "";
  const normalized = command
    .replace(/\\\s*\n\s*/g, " ")
    .trim()
    .replace(/\/(?:Users|home|root)\/[^\s"']+/g, (match: string) =>
      getDisplayPath(match)
    );
  return truncate(normalized, 50);
}

function calculateDiffStats(oldString: string, newString: string) {
  const oldLines = oldString.split("\n");
  const newLines = newString.split("\n");
  const maxLines = Math.max(oldLines.length, newLines.length);
  let addedLines = 0;
  let removedLines = 0;
  for (let i = 0; i < maxLines; i++) {
    if (oldLines[i] !== undefined && newLines[i] !== undefined) {
      if (oldLines[i] !== newLines[i]) {
        removedLines++;
        addedLines++;
      }
    } else if (oldLines[i] !== undefined) {
      removedLines++;
    } else if (newLines[i] !== undefined) {
      addedLines++;
    }
  }
  return { addedLines, removedLines };
}

const subagentMeta: ToolMeta = {
  icon: Sparkles,
  title: (part) => {
    const subagentType = part.input?.subagent_type || "Agent";
    return isAwaitingOutput(part)
      ? `Running ${subagentType}`
      : `${subagentType} completed`;
  },
  subtitle: (part) => truncate(part.input?.description || "", 50),
  variant: "simple",
};

export const toolRegistry: Record<string, ToolMeta> = {
  "tool-Task": subagentMeta,
  // Agent tool: renamed from "Task" in claude-agent-sdk 0.2.63+
  "tool-Agent": subagentMeta,
  "tool-Skill": {
    icon: Sparkles,
    title: () => "Skill",
    subtitle: (part) => part.input?.skill || "",
    variant: "simple",
  },
  "tool-Grep": {
    icon: Search,
    title: (part) => {
      if (isAwaitingOutput(part)) return "Grepping";
      const numFiles = part.output?.numFiles || 0;
      return numFiles > 0 ? `Grepped ${numFiles} files` : "No matches";
    },
    subtitle: (part) => {
      const pattern = part.input?.pattern || "";
      const path = part.input?.path || "";
      return truncate(
        path ? `${pattern} in ${getDisplayPath(path)}` : pattern,
        40
      );
    },
    variant: "simple",
  },
  "tool-Glob": {
    icon: FolderSearch,
    title: (part) => {
      if (isAwaitingOutput(part)) return "Exploring files";
      const numFiles = part.output?.numFiles || 0;
      return numFiles > 0 ? `Found ${numFiles} files` : "No files found";
    },
    subtitle: (part) => truncate(part.input?.pattern || "", 40),
    variant: "simple",
  },
  "tool-Read": {
    icon: Eye,
    title: byState("Reading", "Read"),
    subtitle: inputFileName,
    variant: "simple",
  },
  "tool-Edit": {
    icon: FileCode2,
    title: (part) => inputFileName(part) || "Edit",
    subtitle: (part) => {
      if (isAwaitingOutput(part)) return "";
      const oldString = part.input?.old_string || "";
      const newString = part.input?.new_string || "";
      if (oldString === newString) return "";
      const { addedLines, removedLines } = calculateDiffStats(
        oldString,
        newString
      );
      return `+${addedLines} -${removedLines}`;
    },
    variant: "simple",
  },
  "tool-Write": {
    icon: FilePlus,
    title: () => "Create",
    subtitle: inputFileName,
    variant: "simple",
  },
  "tool-Bash": {
    icon: Terminal,
    title: byState("Running command", "Ran command"),
    subtitle: (part) => commandSummary(part.input?.command || ""),
    variant: "simple",
  },
  "tool-WebFetch": {
    icon: Globe,
    title: byState("Fetching", "Fetched"),
    subtitle: (part) => {
      const url = part.input?.url || "";
      try {
        return new URL(url).hostname.replace("www.", "");
      } catch {
        return url.slice(0, 30);
      }
    },
    variant: "simple",
  },
  "tool-WebSearch": {
    icon: Search,
    title: byState("Searching web", "Searched web"),
    subtitle: (part) => truncate(part.input?.query || "", 40),
    variant: "collapsible",
  },
  "tool-TodoWrite": {
    icon: ListTodo,
    title: (part) => {
      const isAdd = (part.input?.action || "update") === "add";
      if (isAwaitingOutput(part))
        return isAdd ? "Adding todo" : "Updating todos";
      return isAdd ? "Added todo" : "Updated todos";
    },
    subtitle: (part) => {
      const todos = part.input?.todos || [];
      if (todos.length === 0) return "";
      return `${todos.length} ${todos.length === 1 ? "item" : "items"}`;
    },
    variant: "simple",
  },
  "tool-PlanWrite": {
    icon: Sparkles,
    title: (part) => {
      const action = part.input?.action || "create";
      if (isAwaitingOutput(part)) {
        if (action === "create") return "Creating plan";
        if (action === "approve") return "Approving plan";
        return "Updating plan";
      }
      const status = part.input?.plan?.status;
      if (status === "awaiting_approval") return "Plan ready for review";
      if (status === "approved") return "Plan approved";
      if (status === "completed") return "Plan completed";
      return action === "create" ? "Created plan" : "Updated plan";
    },
    variant: "simple",
  },
  "tool-ExitPlanMode": {
    icon: LogOut,
    title: byState("Finishing plan", "Plan complete"),
    variant: "simple",
  },
  "tool-NotebookEdit": {
    icon: FileCode2,
    title: byState("Editing notebook", "Edited notebook"),
    subtitle: inputFileName,
    variant: "simple",
  },
  "tool-BashOutput": {
    icon: Terminal,
    title: byState("Getting output", "Command output"),
    subtitle: (part) => {
      const output = part.output;
      if (typeof output === "string" && output.trim()) return output.trim();
      return commandSummary(part.input?.command || "");
    },
    variant: "simple",
  },
  "tool-KillShell": {
    icon: XCircle,
    title: byState("Stopping shell", "Shell stopped"),
    subtitle: (part) => {
      const pid = part.input?.pid;
      return typeof pid === "number" ? `pid ${pid}` : "";
    },
    variant: "simple",
  },
  "tool-cloning": {
    icon: GitBranch,
    title: byState("Cloning repo", "Repo cloned"),
    subtitle: (part) => part.input?.repo ?? "",
    variant: "simple",
  },
  "tool-Thinking": {
    icon: Sparkles,
    title: byState("Thinking...", "Thought"),
    variant: "collapsible",
  },
};

// MCP tool parsing
const MCP_TOOL_PREFIX = "tool-mcp__";

export type McpToolInfo = {
  serverName: string;
  toolName: string;
  displayName: string;
  category: string;
};

const BUILTIN_MCP_TOOLS: Record<string, McpToolInfo> = {
  "tool-ListMcpResources": {
    serverName: "mcp",
    toolName: "list_resources",
    displayName: "List Resources",
    category: "list",
  },
  "tool-ListMcpResourcesTool": {
    serverName: "mcp",
    toolName: "list_resources",
    displayName: "List Resources",
    category: "list",
  },
  "tool-ReadMcpResource": {
    serverName: "mcp",
    toolName: "read_resource",
    displayName: "Read Resource",
    category: "get",
  },
  "tool-ReadMcpResourceTool": {
    serverName: "mcp",
    toolName: "read_resource",
    displayName: "Read Resource",
    category: "get",
  },
};

export function parseMcpToolType(partType: string): McpToolInfo | null {
  const builtin = BUILTIN_MCP_TOOLS[partType];
  if (builtin) return builtin;
  if (!partType.startsWith(MCP_TOOL_PREFIX)) return null;
  const withoutPrefix = partType.slice(MCP_TOOL_PREFIX.length);
  const separatorIndex = withoutPrefix.indexOf("__");
  if (separatorIndex === -1) return null;
  const serverName = withoutPrefix.slice(0, separatorIndex);
  const toolName = withoutPrefix.slice(separatorIndex + 2);
  return {
    serverName,
    toolName,
    displayName: toolName
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim(),
    category: "other",
  };
}
