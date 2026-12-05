// What the demo asks of the page around it. On the landing page the demo runs
// in a frame and the page answers these messages (see the hero's live demo);
// opened on its own, the demo goes to the site instead.

export type DemoHostMessage = "close" | "download" | "failed" | "ready";

const embedded = window.parent !== window;

const tell = (type: DemoHostMessage): void => {
  window.parent.postMessage(
    { source: "backstage-demo", type },
    window.location.origin
  );
};

export const demoHost = {
  embedded,
  /** The app has drawn its first screen. */
  ready(): void {
    if (embedded) {
      tell("ready");
    }
  },
  /** The app could not start, even after one more try. */
  failed(): void {
    if (embedded) {
      tell("failed");
    }
  },
  /** The window's close button: leave the demo. */
  close(): void {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    }
    if (embedded) {
      tell("close");
    } else {
      window.location.assign("/");
    }
  },
  /** The window's maximise button: fill the screen, or go back. */
  toggleFullscreen(): void {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      document.documentElement.requestFullscreen().catch(() => undefined);
    }
  },
  /** Take the visitor to the real app. */
  download(): void {
    if (embedded) {
      tell("download");
    } else {
      window.location.assign("/download");
    }
  },
};
