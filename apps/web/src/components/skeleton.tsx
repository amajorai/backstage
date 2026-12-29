"use client";

/**
 * Every loading state on the site goes through Skullet: it lays the real
 * component out unseen and draws a bar per line of text and a block per
 * image or control, so nothing moves when the content lands. The one
 * exception is the star count in the nav (landing/site/chrome.tsx), which is
 * on every page and would bring Skullet into each first download.
 *
 * Import from here, not from "skullet/react", so its stylesheet comes along.
 * Colours and motion are set in landing/site/tokens.css (--skullet-*).
 * Samples are for layout only: their text is drawn transparent under the
 * bars and never shows as content.
 */
import "skullet/styles.css";
import {
  SkeletonBox as SkulletBox,
  Skeleton as SkulletSkeleton,
} from "skullet/react";

export const Skeleton = SkulletSkeleton;
export const SkeletonBox = SkulletBox;
