// Images the Sessions and My Channel stand-ins hand back, drawn on a canvas
// so the harness needs no network. A generated image shows the image it was
// given (when there was one) under a coloured band with the prompt, so a
// screenshot proves which source a generation really used.

const WIDTH = 1280;
const HEIGHT = 720;

const canvasOf = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("No 2D canvas in this browser");
  }
  return [canvas, context];
};

const HUES = [12, 48, 160, 205, 265, 320];

const hueFor = (seed: string): number => {
  let sum = 0;
  for (const char of seed) {
    sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  }
  return HUES[sum % HUES.length] ?? 205;
};

const wrapLines = (
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (context.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines.slice(0, 3);
};

/** A 1280x720 cover with a gradient and a title, as a data URL. */
export const titleCard = (title: string, type = "image/jpeg"): string => {
  const [canvas, context] = canvasOf();
  const hue = hueFor(title);
  const gradient = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, `hsl(${hue} 80% 55%)`);
  gradient.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 25%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = "white";
  context.font = "bold 84px system-ui, sans-serif";
  wrapLines(context, title, WIDTH - 160).forEach((line, index) => {
    context.fillText(line, 80, 200 + index * 100);
  });
  return canvas.toDataURL(type, 0.9);
};

/** The instruction `ai-project-generate.ts` puts before a branch's prompt. */
const EDIT_INSTRUCTION = /^Edit the provided image.*?changes them\.\s*/;

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The input image did not decode"));
    image.src = src;
  });

/**
 * The stand-in for a generated image: the first input image (or a fresh
 * gradient) with a band that names the generation and quotes the prompt.
 * Returns bare base64 PNG.
 */
export const generatedImage = async (
  prompt: string,
  input: { mimeType: string; data: string } | undefined,
  variant: number
): Promise<string> => {
  const [canvas, context] = canvasOf();
  if (input) {
    const source = await loadImage(
      `data:${input.mimeType};base64,${input.data}`
    );
    context.drawImage(source, 0, 0, WIDTH, HEIGHT);
  } else {
    const hue = hueFor(`${prompt}${variant}`);
    const gradient = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
    gradient.addColorStop(0, `hsl(${hue} 75% 50%)`);
    gradient.addColorStop(1, `hsl(${(hue + 90) % 360} 70% 22%)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, WIDTH, HEIGHT);
  }
  const bandTop = input ? HEIGHT - 180 - variant * 6 : HEIGHT - 180;
  context.fillStyle = `hsl(${hueFor(prompt)} 70% 18% / 0.85)`;
  context.fillRect(0, bandTop, WIDTH, 180);
  context.fillStyle = "white";
  context.font = "bold 40px system-ui, sans-serif";
  context.fillText(
    input
      ? `Edited from the source image (v${variant + 1})`
      : `New image (v${variant + 1})`,
    40,
    bandTop + 60
  );
  context.font = "32px system-ui, sans-serif";
  // The user's words only: a branch's edit instruction is the same each time.
  const userText = prompt.replace(EDIT_INSTRUCTION, "");
  wrapLines(context, `"${userText}"`, WIDTH - 80)
    .slice(0, 2)
    .forEach((line, index) => {
      context.fillText(line, 40, bandTop + 110 + index * 40);
    });
  return canvas.toDataURL("image/png").split(",")[1] ?? "";
};
