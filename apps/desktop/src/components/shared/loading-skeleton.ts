/**
 * Every loading state in the app goes through Skullet: it lays the real
 * component out unseen and draws a bar per line of text and a block per
 * image or control, so nothing moves when the data lands.
 *
 * Import from here, not from "skullet/react", so its stylesheet comes along
 * in every entry (app, live demo, harness). Colours and motion are set in
 * index.css (--skullet-*).
 *
 * Samples passed to <Skeleton sample> are for layout only: their text is
 * drawn transparent under the bars and never shows as content.
 */
import "skullet/styles.css";
import {
  SkeletonBox as SkulletBox,
  Skeleton as SkulletSkeleton,
} from "skullet/react";

export const Skeleton = SkulletSkeleton;
export const SkeletonBox = SkulletBox;
