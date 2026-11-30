// Lottie data for the two spiral loader phases. Both animations share one
// path and differ only in name, length and trim path easing, so they are
// built from a single template.

type Ease = { x: number; y: number };

interface TrimEase {
  in: Ease;
  out: Ease;
}

interface SpiralAnimationOptions {
  name: string;
  /** Total frames; the keyframes end on the last one. */
  frames: number;
  trimEnd: TrimEase;
  trimStart: TrimEase;
}

const SPIRAL_IN_TANGENTS = [
  [0, 0],
  [-0.289, 3.296],
  [2.218, 0],
  [-0.23, -2.627],
  [-4.452, 0],
  [-0.289, 3.296],
  [2.218, 0],
  [-0.23, -2.627],
  [-4.452, 0],
  [-0.289, 3.296],
  [2.218, 0],
  [-0.232, -2.627],
  [-4.443, 0],
];

const SPIRAL_OUT_TANGENTS = [
  [4.452, 0],
  [0.23, -2.627],
  [-2.218, 0],
  [0.289, 3.296],
  [4.452, 0],
  [0.23, -2.627],
  [-2.218, 0],
  [0.289, 3.296],
  [4.452, 0],
  [0.23, -2.627],
  [-2.218, 0],
  [0.292, 3.296],
  [0, 0],
];

const SPIRAL_VERTICES = [
  [-12, 6],
  [-4.975, -1.012],
  [-8, -6],
  [-11.025, -1.012],
  [-4, 6],
  [3.025, -1.012],
  [0, -6],
  [-3.025, -1.012],
  [4, 6],
  [11.025, -1.012],
  [8, -6],
  [4.98, -1.012],
  [12, 6],
];

const still = <T>(k: T) => ({ a: 0, k });

/** Animated property going from `from` at frame 0 to `to` at `lastFrame`. */
function tween<T>(from: T, to: T, lastFrame: number, ease: TrimEase) {
  return {
    a: 1,
    k: [
      { o: ease.out, i: ease.in, s: from, t: 0 },
      { s: to, t: lastFrame },
    ],
  };
}

const LINEAR_EASE: TrimEase = {
  out: { x: 0.167, y: 0.167 },
  in: { x: 0.833, y: 0.833 },
};

function createSpiralAnimation({
  name,
  frames,
  trimEnd,
  trimStart,
}: SpiralAnimationOptions) {
  const lastFrame = frames - 1;
  return {
    nm: name,
    h: 16,
    w: 16,
    meta: { g: "@lottiefiles/toolkit-js 0.71.7" },
    layers: [
      {
        ty: 4,
        nm: "Vector 5821 copy Outlines",
        sr: 1,
        st: 0,
        op: frames,
        ip: 0,
        ln: "18",
        hasMask: false,
        ao: 0,
        ks: {
          a: still([12.5, 6.5, 0]),
          s: still([100, 100, 100]),
          p: tween([12, 8, 0], [4, 8, 0], lastFrame, LINEAR_EASE),
          r: still(0),
          sa: still(0),
          o: still(24),
        },
        shapes: [
          {
            ty: "gr",
            nm: "Group 1",
            it: [
              {
                ty: "sh",
                nm: "Path 1",
                d: 1,
                ks: still({
                  c: false,
                  i: SPIRAL_IN_TANGENTS,
                  o: SPIRAL_OUT_TANGENTS,
                  v: SPIRAL_VERTICES,
                }),
              },
              {
                ty: "st",
                nm: "Stroke 1",
                lc: 2,
                lj: 2,
                ml: 4,
                o: still(100),
                w: still(1.4),
                c: still([1, 1, 1]),
              },
              {
                ty: "tr",
                a: still([0, 0]),
                s: still([100, 100]),
                p: still([12.5, 6.5]),
                r: still(0),
                sa: still(0),
                o: still(100),
              },
            ],
          },
          {
            ty: "tm",
            nm: "Trim Paths 1",
            e: tween([44], [77], lastFrame, trimEnd),
            o: still(0),
            s: tween([23], [57], lastFrame, trimStart),
            m: 1,
          },
        ],
        ind: 1,
      },
    ],
    v: "5.7.0",
    fr: 60,
    op: frames,
    ip: 0,
    assets: [],
  };
}

export const spiralFastData = createSpiralAnimation({
  name: "spiral2",
  frames: 30,
  trimEnd: { out: { x: 0.341, y: 0.488 }, in: { x: 0.269, y: 0.75 } },
  trimStart: { out: { x: 0.32, y: 0.154 }, in: { x: 0.826, y: 0.579 } },
});

export const spiralSlowData = createSpiralAnimation({
  name: "spiral1",
  frames: 60,
  trimEnd: { out: { x: 0.341, y: 0.992 }, in: { x: 0.269, y: 0.491 } },
  trimStart: { out: { x: 0.32, y: 0.313 }, in: { x: 0.826, y: 0.143 } },
});
