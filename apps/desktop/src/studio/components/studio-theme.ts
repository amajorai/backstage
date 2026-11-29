/**
 * The studio's accent: stage brass instead of the app-wide blue, scoped to the
 * video editor and the recorder. Put it on a root element; everything inside
 * that uses `primary` or `ring` (buttons, sliders, switches, focus) picks it up.
 * Text on it stays dark in both themes, like a lit brass plate.
 */
export const STUDIO_ACCENT =
  "[--primary:oklch(0.78_0.14_76)] [--primary-foreground:oklch(0.23_0.04_60)] [--ring:oklch(0.78_0.14_76)] dark:[--primary:oklch(0.81_0.135_80)]";
