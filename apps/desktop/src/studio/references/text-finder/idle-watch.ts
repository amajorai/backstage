// Tells when nothing has happened for a while, to give back the memory of
// the models.

export interface IdleWatch {
  /** A job starts. */
  enter: () => void;
  /** A job is over, whether or not it worked. */
  leave: () => void;
}

/** Calls `onIdle` once no job has been open for `afterMs`. */
export const createIdleWatch = (
  onIdle: () => void,
  afterMs: number
): IdleWatch => {
  let open = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    enter: () => {
      open += 1;
      clearTimeout(timer);
    },
    leave: () => {
      open -= 1;
      if (open === 0) {
        timer = setTimeout(onIdle, afterMs);
      }
    },
  };
};
