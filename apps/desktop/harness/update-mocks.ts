// The updater and install-kind commands for the whole-app harness page, so
// the silent update flow can be looked at without a release. URL switch:
//   ?update=ready        an update is found, downloads in about 2 s, then the
//                        "Update ready" prompt shows
//   ?update=downloading  the download stops at 40% (Settings while it runs)
//   ?update=fail         the download fails (the automatic flow stays quiet)
// Without the switch the updater finds nothing. Installing does nothing here.

type Row = Record<string, unknown>;

const mode = new URLSearchParams(window.location.search).get("update");

/** The harness turns the automatic check on when it shows an update. */
export const updateCheckOn = mode !== null;

const UPDATE_RID = 9001;
const BYTES_RID = 9002;
const TOTAL_BYTES = 40_000_000;
const CHUNKS = 10;

interface ChannelLike {
  onmessage: (message: unknown) => void;
}

const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const download = async (record: Row): Promise<number> => {
  const channel = record.onEvent as ChannelLike | undefined;
  const send = (message: unknown) => channel?.onmessage(message);
  send({ event: "Started", data: { contentLength: TOTAL_BYTES } });
  const stopAt = mode === "downloading" ? 4 : CHUNKS;
  for (let i = 0; i < stopAt; i++) {
    await sleep(200);
    send({ event: "Progress", data: { chunkLength: TOTAL_BYTES / CHUNKS } });
  }
  if (mode === "downloading") {
    // Stays here: the page shows a download in progress.
    await new Promise(() => undefined);
  }
  if (mode === "fail") {
    throw new Error("signature verification failed");
  }
  send({ event: "Finished" });
  return BYTES_RID;
};

/** Answers the updater and install commands; undefined means "not mine". */
export const updateCommand = async (
  cmd: string,
  record: Row
): Promise<{ value: unknown } | undefined> => {
  switch (cmd) {
    case "plugin:updater|check":
      return {
        value: mode
          ? {
              rid: UPDATE_RID,
              currentVersion: "2.0.8",
              version: "2.0.9",
              date: "2026-12-09 01:00:00.0 +00:00:00",
              body: "## Changes\n- Updates install in the background\n- Restart when you are ready",
              rawJson: {},
            }
          : null,
      };
    case "plugin:updater|download":
      return { value: await download(record) };
    case "plugin:updater|install":
      return { value: null };
    // The prompt waits while the window is in the tray.
    case "plugin:window|is_visible":
      return { value: true };
    case "update_install_info":
      return { value: { kind: "nsisCurrentUser", silent: true } };
    case "mark_update_quit":
    case "set_update_installing":
      return { value: null };
    default:
      return undefined;
  }
};
