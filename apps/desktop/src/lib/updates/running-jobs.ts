// Work in progress that a restart would kill: an export, an AI generation,
// a backup. Each one registers itself while it runs, so restarting to
// update can wait for it instead of cutting it off. Not a progress system:
// only "is anything running, and what".

import { useEffect } from "react";

const jobs = new Map<symbol, string>();

/** Registers one running job by its label; returns the function that ends it. */
export const beginJob = (label: string): (() => void) => {
  const id = Symbol(label);
  jobs.set(id, label);
  return () => {
    jobs.delete(id);
  };
};

/** The label of the oldest job still running, or null when none is. */
export const runningJob = (): string | null => {
  for (const label of jobs.values()) {
    return label;
  }
  return null;
};

/** Registers a job for as long as `active` is true and the caller is mounted. */
export const useRunningJob = (active: boolean, label: string): void => {
  useEffect(() => (active ? beginJob(label) : undefined), [active, label]);
};
