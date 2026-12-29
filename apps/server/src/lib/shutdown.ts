type Work = () => Promise<unknown>;

const works: Work[] = [];

/**
 * Work to finish before the process ends on SIGTERM. One handler runs all of
 * it, so a quick one does not end the process while another still needs time.
 */
export function onShutdown(work: Work) {
  if (works.length === 0) {
    process.on("SIGTERM", () => {
      Promise.allSettled(works.map((run) => run())).finally(() =>
        process.exit(0)
      );
    });
  }
  works.push(work);
}
