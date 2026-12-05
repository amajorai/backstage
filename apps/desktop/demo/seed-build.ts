// Dev only: draws the demo's example designs with the app's own stores and
// renderer, so they are real projects a visitor can open and edit. In the dev
// demo's console:
//   await __demo.buildSeed()   make the examples (start from an empty seed)
//   await __demo.saveSeed()    write them to public/seed/
// The characters are the Backstage cast from the brand kit.
import { renderLayersToCanvas } from "@/lib/canvas-renderer";
import type { Layer } from "@/stores/use-editor-store";
import { useFolderStore } from "@/stores/use-folder-store";
import { useGalleryStore } from "@/stores/use-gallery-store";
import botSvg from "../../web/public/brand/cast/backstage-bot.svg?raw";
import clipSvg from "../../web/public/brand/cast/backstage-clip.svg?raw";
import frameSvg from "../../web/public/brand/cast/backstage-frame.svg?raw";
import recSvg from "../../web/public/brand/cast/backstage-rec.svg?raw";

const RED = "#ff5a47";
const ORANGE = "#ff9a3d";
const YELLOW = "#ffc83d";
const GREEN = "#2fc27f";
const TEAL = "#1fc2b0";
const BLUE = "#4f9dff";
const VIOLET = "#8d74ff";
const PINK = "#ff8fc6";
const INK = "#1c1a1a";
const CREAM = "#fbf6ec";

const DISPLAY = "Bricolage Grotesque";
const BODY = "Instrument Sans";
// The cast is drawn on a 120 by 150 board.
const CAST_RATIO = 0.8;

const base = (name: string) => ({
  id: crypto.randomUUID(),
  name,
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
});

const background = (width: number, height: number, fill: string): Layer => ({
  ...base("Background"),
  type: "shape",
  shapeType: "rect",
  locked: true,
  width,
  height,
  fill,
  stroke: "",
  strokeWidth: 0,
  cornerRadius: 0,
});

const shape = (
  name: string,
  shapeType: "ellipse" | "rect" | "star",
  box: [number, number, number, number],
  fill: string,
  more: { cornerRadius?: number; opacity?: number; rotation?: number } = {}
): Layer => ({
  ...base(name),
  type: "shape",
  shapeType,
  x: box[0],
  y: box[1],
  width: box[2],
  height: box[3],
  fill,
  stroke: "",
  strokeWidth: 0,
  cornerRadius: more.cornerRadius ?? 0,
  opacity: more.opacity ?? 1,
  rotation: more.rotation ?? 0,
  ...(shapeType === "star" ? { starPoints: 4, innerRadiusRatio: 0.42 } : {}),
});

interface TextOptions {
  align?: "center" | "left" | "right";
  backgroundColor?: string;
  fontFamily?: string;
  letterSpacing?: number;
  lineHeight?: number;
  rotation?: number;
  shadow?: string;
}

const text = (
  content: string,
  box: [number, number, number],
  fontSize: number,
  fill: string,
  options: TextOptions = {}
): Layer => ({
  ...base(content.replaceAll("\n", " ")),
  type: "text",
  text: content,
  x: box[0],
  y: box[1],
  width: box[2],
  rotation: options.rotation ?? 0,
  fontSize,
  fontFamily: options.fontFamily ?? DISPLAY,
  fontStyle: "bold",
  fill,
  stroke: "",
  strokeWidth: 0,
  shadowColor: options.shadow ?? "",
  shadowBlur: 0,
  shadowOffsetX: options.shadow ? Math.round(fontSize * 0.06) : 0,
  shadowOffsetY: options.shadow ? Math.round(fontSize * 0.06) : 0,
  align: options.align ?? "left",
  lineHeight: options.lineHeight ?? 0.95,
  letterSpacing: options.letterSpacing ?? 0,
  ...(options.backgroundColor
    ? {
        backgroundColor: options.backgroundColor,
        backgroundPadding: Math.round(fontSize * 0.42),
        backgroundCornerRadius: 999,
      }
    : {}),
});

const cast = (
  name: string,
  svgString: string,
  x: number,
  y: number,
  height: number,
  rotation = 0
): Layer => ({
  ...base(name),
  type: "svg",
  svgString,
  colorMap: {},
  x,
  y,
  width: Math.round(height * CAST_RATIO),
  height,
  rotation,
});

interface Design {
  folder?: string;
  height: number;
  layers: Layer[];
  name: string;
  width: number;
}

const designs = (): Design[] => [
  {
    name: "New video this Friday",
    width: 1280,
    height: 720,
    layers: [
      background(1280, 720, ORANGE),
      shape("Sun", "ellipse", [720, 90, 600, 600], YELLOW),
      shape("Spark", "star", [640, 70, 100, 100], CREAM, { rotation: 12 }),
      shape("Spark", "star", [90, 560, 80, 80], INK, { rotation: -10 }),
      cast("Rec", recSvg, 850, 150, 460, 5),
      text("NEW\nVIDEO", [80, 110, 700], 190, INK, { lineHeight: 0.88 }),
      text("OUT FRIDAY", [200, 560, 330], 40, CREAM, { backgroundColor: INK }),
    ],
  },
  {
    name: "Record. Edit. Done.",
    width: 1280,
    height: 720,
    layers: [
      background(1280, 720, VIOLET),
      shape("Floor", "ellipse", [760, 120, 600, 600], PINK),
      shape("Spark", "star", [640, 70, 90, 90], YELLOW, { rotation: 14 }),
      cast("Frame", frameSvg, 880, 170, 450, 5),
      text("RECORD.", [80, 110, 760], 132, CREAM, { shadow: INK }),
      text("EDIT.", [80, 280, 760], 132, YELLOW, { shadow: INK }),
      text("DONE.", [80, 450, 760], 132, INK),
    ],
  },
  {
    name: "Channel art",
    width: 1280,
    height: 720,
    layers: [
      background(1280, 720, CREAM),
      shape("Floor", "ellipse", [80, 400, 210, 210], YELLOW),
      shape("Floor", "ellipse", [520, 380, 250, 250], PINK),
      shape("Floor", "ellipse", [960, 400, 220, 220], BLUE, { opacity: 0.5 }),
      cast("Frame", frameSvg, 120, 350, 300, -6),
      cast("Clip", clipSvg, 400, 380, 280, 4),
      cast("Rec", recSvg, 680, 340, 320, 6),
      cast("Bot", botSvg, 960, 390, 270, -3),
      text("Backstage", [80, 60, 1120], 170, INK, {
        align: "center",
        lineHeight: 1,
      }),
      text("New videos every Friday", [80, 250, 1120], 44, INK, {
        align: "center",
        fontFamily: BODY,
        lineHeight: 1.2,
      }),
    ],
  },
  {
    name: "The Backstage Show, cover",
    folder: "Podcast",
    width: 1080,
    height: 1080,
    layers: [
      background(1080, 1080, BLUE),
      shape("Floor", "ellipse", [480, 290, 560, 560], CREAM),
      shape("Spark", "star", [860, 90, 130, 130], YELLOW, { rotation: 10 }),
      shape("Spark", "star", [110, 880, 100, 100], INK, { rotation: -8 }),
      cast("Clip", clipSvg, 640, 340, 450, 3),
      text("THE\nBACKSTAGE\nSHOW", [70, 300, 540], 90, INK, {
        lineHeight: 0.92,
      }),
      text("EPISODE 12", [90, 620, 300], 40, CREAM, { backgroundColor: INK }),
    ],
  },
  {
    name: "My agent made this",
    width: 1280,
    height: 720,
    layers: [
      background(1280, 720, INK),
      shape("Floor", "ellipse", [760, 100, 600, 600], GREEN),
      shape("Spark", "star", [700, 540, 100, 100], PINK, { rotation: -12 }),
      shape("Dot", "ellipse", [640, 110, 46, 46], YELLOW),
      cast("Bot", botSvg, 880, 140, 460, -5),
      text("NO HANDS", [98, 92, 250], 34, INK, { backgroundColor: GREEN }),
      text("MY AGENT\nMADE THIS", [80, 190, 760], 128, CREAM),
      text("It made the thumbnail while I slept", [84, 480, 660], 36, CREAM, {
        fontFamily: BODY,
        lineHeight: 1.25,
      }),
    ],
  },
  {
    name: "Edit in half the time",
    width: 1280,
    height: 720,
    layers: [
      background(1280, 720, YELLOW),
      shape("Floor", "ellipse", [-60, 110, 600, 600], BLUE),
      shape("Spark", "star", [470, 60, 96, 96], RED, { rotation: 10 }),
      cast("Clip", clipSvg, 90, 150, 480, -6),
      shape("Highlight", "rect", [556, 268, 640, 150], RED, {
        cornerRadius: 22,
        rotation: -2,
      }),
      text("EDIT IN", [580, 110, 660], 128, INK),
      text("HALF THE", [580, 276, 660], 128, CREAM),
      text("TIME", [580, 442, 660], 128, INK),
    ],
  },
  {
    name: "Launch day, teal version",
    folder: "Launch week",
    width: 1280,
    height: 720,
    layers: [
      background(1280, 720, TEAL),
      shape("Floor", "ellipse", [760, 90, 580, 580], CREAM),
      shape("Spark", "star", [680, 80, 96, 96], YELLOW, { rotation: 12 }),
      cast("Rec", recSvg, 870, 140, 460, 6),
      text("LAUNCH DAY", [98, 92, 290], 34, CREAM, { backgroundColor: INK }),
      text("WE SHIP\nTODAY", [80, 190, 700], 150, INK),
    ],
  },
  {
    name: "Launch day thumbnail",
    folder: "Launch week",
    width: 1280,
    height: 720,
    layers: [
      background(1280, 720, RED),
      shape("Floor", "ellipse", [760, 90, 580, 580], YELLOW),
      shape("Spark", "star", [680, 80, 96, 96], CREAM, { rotation: 12 }),
      shape("Spark", "star", [690, 560, 70, 70], INK, { rotation: -8 }),
      cast("Rec", recSvg, 870, 140, 460, 6),
      text("LAUNCH DAY", [98, 92, 290], 34, INK, { backgroundColor: YELLOW }),
      text("WE SHIP\nTODAY", [80, 190, 700], 150, CREAM, { shadow: INK }),
    ],
  },
];

const FOLDER_COLOURS: Record<string, string> = {
  "Launch week": RED,
  Podcast: BLUE,
};

const preview = async (design: Design): Promise<string> => {
  const canvas = document.createElement("canvas");
  canvas.width = design.width;
  canvas.height = design.height;
  await renderLayersToCanvas(
    design.layers,
    design.width,
    design.height,
    canvas
  );
  return canvas.toDataURL("image/png");
};

/** Makes the example designs and folders in the running demo. */
export const buildSeed = async (): Promise<string> => {
  const folders = new Map<string, string>();
  for (const [name, colour] of Object.entries(FOLDER_COLOURS)) {
    const folder = await useFolderStore.getState().createFolder(name, colour);
    folders.set(name, folder.id);
  }
  const all = designs();
  for (const design of all) {
    const id = await useGalleryStore
      .getState()
      .saveProject(
        null,
        design.name,
        await preview(design),
        design.layers as never,
        design.width,
        design.height
      );
    const folderId = design.folder ? folders.get(design.folder) : undefined;
    if (folderId) {
      await useGalleryStore.getState().setThumbnailFolder(id, folderId);
    }
  }
  return `Made ${all.length} designs and ${folders.size} folders.`;
};
