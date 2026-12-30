/** Something that loads one time and is at hand from then on. */
export interface LoadOnce<T> {
  /** The loaded value, or null while it is not here. */
  current: () => T | null;
  /** Loads it, or joins the load that runs. After a failure it starts anew. */
  load: () => Promise<T>;
}

export const loadOnce = <T>(start: () => Promise<T>): LoadOnce<T> => {
  let value: T | null = null;
  let running: Promise<T> | null = null;
  const run = (): Promise<T> =>
    start().then(
      (loaded) => {
        value = loaded;
        return loaded;
      },
      (error: unknown) => {
        running = null;
        throw error;
      }
    );
  return {
    current: () => value,
    load: () => {
      running ??= run();
      return running;
    },
  };
};
