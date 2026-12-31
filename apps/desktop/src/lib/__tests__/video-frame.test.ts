import { describe, expect, test } from "bun:test";
import { captureFrame, videoProblem } from "@/lib/video-frame";

const PNG = "data:image/png;base64,AAAA";

const makeVideo = (state: {
  errorCode?: number;
  readyState?: number;
  width?: number;
}): HTMLVideoElement =>
  ({
    error: state.errorCode ? { code: state.errorCode } : null,
    readyState: state.readyState ?? 4,
    videoWidth: state.width ?? 640,
    videoHeight: state.width === 0 ? 0 : 360,
  }) as unknown as HTMLVideoElement;

/** A canvas that counts its draws and exports what `toDataURL` gives. */
const makeCanvas = (toDataURL: () => string = () => PNG) => {
  const drawn: number[][] = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: (_video: unknown, ...box: number[]) => {
        drawn.push(box);
      },
    }),
    toDataURL,
  } as unknown as HTMLCanvasElement;
  return { canvas, drawn };
};

describe("videoProblem", () => {
  test("a file that cannot be decoded gives the reason", () => {
    expect(videoProblem(makeVideo({ errorCode: 4, width: 0 }))).toBe(
      "This video format cannot be played here."
    );
    expect(videoProblem(makeVideo({ errorCode: 3 }))).toBe(
      "The video file is damaged and could not be decoded."
    );
  });

  test("a file that loads with sound but no picture is a problem", () => {
    expect(videoProblem(makeVideo({ width: 0 }))).toBe(
      "The picture in this video cannot be shown here."
    );
  });

  test("a video with a picture is not a problem", () => {
    expect(videoProblem(makeVideo({}))).toBeNull();
  });
});

describe("captureFrame", () => {
  test("draws the whole picture at the size of the video", () => {
    const { canvas, drawn } = makeCanvas();
    expect(captureFrame(makeVideo({}), canvas)).toBe(PNG);
    expect(drawn).toEqual([[0, 0, 640, 360]]);
  });

  test("a video without a picture gives no frame", () => {
    const { canvas, drawn } = makeCanvas();
    expect(captureFrame(makeVideo({ width: 0 }), canvas)).toBeNull();
    expect(drawn).toEqual([]);
  });

  test("a moment that is not decoded yet gives no empty frame", () => {
    const { canvas, drawn } = makeCanvas();
    expect(captureFrame(makeVideo({ readyState: 1 }), canvas)).toBeNull();
    expect(drawn).toEqual([]);
  });

  test("a canvas that gives no image, or refuses, is a failed capture", () => {
    const empty = makeCanvas(() => "data:,");
    expect(captureFrame(makeVideo({}), empty.canvas)).toBeNull();
    const refused = makeCanvas(() => {
      throw new Error("The canvas is tainted");
    });
    expect(captureFrame(makeVideo({}), refused.canvas)).toBeNull();
  });
});
