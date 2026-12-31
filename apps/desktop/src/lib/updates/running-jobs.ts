// Work in progress that a restart would kill: an export, an AI generation,
// a backup. Each one registers itself while it runs, so restarting to
// update can wait for it instead of cutting it off, and a quit asks first. Not a progress system:
// only "is anything running, and what".

import { useEffect } from "react";

const jobs = new Map<symbol, string>();
const listeners = new Set<() => void>();

const changed = (): void => {
  for (const listener of listeners) {
    listener();
  }
};

/** Calls `listener` when a job starts or ends; returns what stops it. */
export const onJobsChange = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Registers one running job by its label; returns the function that ends it. */
export const beginJob = (label: string): (() => void) => {
  const id = Symbol(label);
  jobs.set(id, label);
  changed();
  return () => {
    if (jobs.delete(id)) {
      changed();
    }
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
