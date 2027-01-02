// A plain colour or an even gradient through a set of pixels: each of red,
// green and blue as a flat slope over the picture. A CSS linear gradient is
// exactly that, so its end colours and angle follow from the slope. Pure.

import {
  channelDistance,
  type Rgb,
  toHex,
} from "@/studio/references/measure/pixels";
import type { LayoutFinding } from "@/studio/references/types";

export interface PlaneSample {
  /** -0.5 to 0.5 over the width and the height. */
  u: number;
  v: number;
  colour: Rgb;
}

/** Value in the middle, slope to the right and slope down, per channel. */
export type Plane = readonly [Slope, Slope, Slope];
type Slope = readonly [middle: number, right: number, down: number];

/** A change of one channel over the frame from which it is a gradient. */
const GRADIENT_STEP = 14;

const determinant = (
  a: readonly number[],
  b: readonly number[],
  c: readonly number[]
): number =>
  a[0] * (b[1] * c[2] - b[2] * c[1]) -
  a[1] * (b[0] * c[2] - b[2] * c[0]) +
  a[2] * (b[0] * c[1] - b[1] * c[0]);

const slopeOf = (
  samples: readonly PlaneSample[],
  channel: 0 | 1 | 2
): Slope => {
  let uu = 0;
  let vv = 0;
  let uv = 0;
  let su = 0;
  let sv = 0;
  let sz = 0;
  let uz = 0;
  let vz = 0;
  for (const { u, v, colour } of samples) {
    const z = colour[channel];
    uu += u * u;
    vv += v * v;
    uv += u * v;
    su += u;
    sv += v;
    sz += z;
    uz += u * z;
    vz += v * z;
  }
  const n = samples.length;
  // Normal equations, solved with Cramer's rule (the matrix is symmetric).
  const first = [n, su, sv];
  const second = [su, uu, uv];
  const third = [sv, uv, vv];
  const whole = determinant(first, second, third);
  if (Math.abs(whole) < 1e-6) {
    return [n > 0 ? sz / n : 0, 0, 0];
  }
  const answer = [sz, uz, vz];
  return [
    determinant(answer, second, third) / whole,
    determinant(first, answer, third) / whole,
    determinant(first, second, answer) / whole,
  ];
};

export const planeAt = (plane: Plane, u: number, v: number): Rgb => [
  plane[0][0] + plane[0][1] * u + plane[0][2] * v,
  plane[1][0] + plane[1][1] * u + plane[1][2] * v,
  plane[2][0] + plane[2][1] * u + plane[2][2] * v,
];

export interface PlaneFit {
  plane: Plane;
  /** Share of the samples on the plane. */
  share: number;
}

/** The plane most samples lie on; a logo on the border does not pull it. */
export const fitPlane = (
  samples: readonly PlaneSample[],
  tolerance: number
): PlaneFit | null => {
  if (samples.length < 8) {
    return null;
  }
  const planeThrough = (points: readonly PlaneSample[]): Plane => [
    slopeOf(points, 0),
    slopeOf(points, 1),
    slopeOf(points, 2),
  ];
  const onPlane = (plane: Plane, within: number) =>
    samples.filter(
      ({ u, v, colour }) =>
        channelDistance(planeAt(plane, u, v), colour) <= within
    );
  let plane = planeThrough(samples);
  for (const within of [tolerance * 3, tolerance * 1.5, tolerance]) {
    const near = onPlane(plane, within);
    if (near.length < samples.length * 0.3) {
      break;
    }
    plane = planeThrough(near);
  }
  return { plane, share: onPlane(plane, tolerance).length / samples.length };
};

/** The plane as a background of the editor (CSS angle: 0 up, 90 right). */
export const planeBackground = (
  plane: Plane,
  width: number,
  height: number
): LayoutFinding["background"] => {
  const reach = plane.map(
    ([, right, down]) => Math.abs(right) + Math.abs(down)
  );
  if (Math.max(...reach) < GRADIENT_STEP) {
    return { type: "color", color: toHex(planeAt(plane, 0, 0)) };
  }
  const [, right, down] = plane[reach.indexOf(Math.max(...reach))];
  // Slopes are per width and per height; the angle is in real pixels.
  let dx = right / width;
  let dy = down / height;
  const length = Math.hypot(dx, dy);
  dx /= length;
  dy /= length;
  // The same gradient can be written both ways round; take the one going
  // down, the way people write them.
  if (dy < -0.01 || (Math.abs(dy) <= 0.01 && dx < 0)) {
    dx = -dx;
    dy = -dy;
  }
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const u = (dx * half) / width;
  const v = (dy * half) / height;
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return {
    type: "gradient",
    from: toHex(planeAt(plane, -u, -v)),
    to: toHex(planeAt(plane, u, v)),
    angle: Math.round((angle + 360) % 360),
  };
};
