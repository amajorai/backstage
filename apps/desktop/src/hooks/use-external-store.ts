import { useCallback, useSyncExternalStore } from "react";
import { useLazyRef } from "@/hooks/use-lazy-ref";

/** A tiny mutable store read through `useSyncExternalStore`. */
export interface ExternalStore<S extends object> {
  subscribe: (callback: () => void) => () => void;
  getState: () => S;
  /** Sets one key; does nothing when the value is the same (`Object.is`). */
  setState: <K extends keyof S>(key: K, value: S[K]) => void;
  /** Tells subscribers to re-read, after a silent mutation of `getState()`. */
  notify: () => void;
}

/** Called after a key changed and before subscribers are notified. */
export type StoreChangeHandler<S extends object> = <K extends keyof S>(
  key: K,
  value: S[K]
) => void;

export function createExternalStore<S extends object>(
  initialState: S,
  onChange?: StoreChangeHandler<S>
): ExternalStore<S> {
  const listeners = new Set<() => void>();
  const state = initialState;

  const store: ExternalStore<S> = {
    subscribe: (callback) => {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    getState: () => state,
    setState: (key, value) => {
      if (Object.is(state[key], value)) {
        return;
      }
      state[key] = value;
      onChange?.(key, value);
      store.notify();
    },
    notify: () => {
      for (const callback of listeners) {
        callback();
      }
    },
  };
  return store;
}

/** Creates the store once per component instance. */
export function useCreateExternalStore<S extends object>(
  createInitialState: () => S,
  onChange?: StoreChangeHandler<S>
): ExternalStore<S> {
  return useLazyRef(() => createExternalStore(createInitialState(), onChange))
    .current;
}

/** Subscribes to the slice of the store picked by `selector`. */
export function useExternalStoreSelector<S extends object, T>(
  store: ExternalStore<S>,
  selector: (state: S) => T
): T {
  const getSnapshot = useCallback(
    () => selector(store.getState()),
    [store, selector]
  );
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
