/** The result of `work`, or the reason of the cancel when that comes first. */
export async function untilAborted<T>(
  work: Promise<T>,
  signal: AbortSignal
): Promise<T> {
  let stop = () => {
    // Set below
  };
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
  });
  signal.addEventListener("abort", stop);
  if (signal.aborted) {
    stop();
  }
  try {
    return await Promise.race([aborted, work]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
