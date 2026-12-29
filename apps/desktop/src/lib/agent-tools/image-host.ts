// What the image tools need from the app (`ImageToolHost`) and the data they
// exchange with it. The real host is in `app-host.ts`.

import type { EditorState, Layer } from "@/stores/use-editor-store";
import type { ToolImageMimeType } from "./types";

export type EditorApi = EditorState;

export interface ProjectSummary {
  canvasHeight: number;
  canvasWidth: number;
  createdAt: unknown;
  id: string;
  name: string;
  updatedAt: unknown;
}

export interface ActiveProject {
  id: string;
  name: string;
}

export type ImageSource =
  | { kind: "path"; path: string }
  | { kind: "url"; url: string }
  | { kind: "base64"; base64: string; mimeType: string };

export interface LoadedImage {
  dataUrl: string;
  height: number;
  width: number;
}

export interface BoundsBox {
  height: number;
  label: string;
  rotation: number;
  width: number;
  x: number;
  y: number;
}

export interface RenderRequest {
  /** Boxes in canvas pixels, drawn on top with their label. */
  boxes?: BoundsBox[];
  canvasHeight: number;
  canvasWidth: number;
  /**
   * The image becomes an exported file: the host adds the free-version
   * badge when the user has no license (lib/watermark.ts).
   */
  forExport?: boolean;
  format: "png" | "jpeg";
  layers: readonly Layer[];
  outputHeight: number;
  outputWidth: number;
  /** JPEG quality, 0 to 1. */
  quality: number;
}

export interface RenderedImage {
  /** Base64 without a `data:` prefix. */
  base64: string;
  height: number;
  mimeType: ToolImageMimeType;
  width: number;
}

export interface WrittenExport {
  bytes: number;
  path: string;
}

/** Everything the image tools need from the app. */
export interface ImageToolHost {
  activeProject: () => ActiveProject | null;
  /** Creates a blank project, opens it, returns its id. */
  createProject: (
    name: string,
    width: number,
    height: number
  ) => Promise<string>;
  editor: () => EditorApi;
  listProjects: () => ProjectSummary[];
  /** Reads an image from one source and measures it. Throws with a reason. */
  loadImage: (source: ImageSource) => Promise<LoadedImage>;
  navigate: (page: string) => void;
  /** False when no project has this id. */
  openProject: (projectId: string) => boolean;
  render: (request: RenderRequest) => Promise<RenderedImage>;
  /** Saves the active project and returns its id. Throws when none is open. */
  saveActiveProject: () => Promise<string>;
  /** Writes into Backstage's export folder; the name is only a hint. */
  writeExport: (
    image: RenderedImage,
    fileName: string
  ) => Promise<WrittenExport>;
}
