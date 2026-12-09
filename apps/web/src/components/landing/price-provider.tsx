"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  isLaunchPrice,
  LAUNCH_ENDS_AT,
  LAUNCH_PRICE,
  LIST_PRICE,
} from "./price";

// setTimeout holds at most a signed 32-bit number of milliseconds.
const MAX_TIMEOUT = 2 ** 31 - 1;

const LaunchContext = createContext<boolean | null>(null);

/**
 * Starts from the server's answer, so the first client render matches the
 * HTML, then checks the visitor's clock and flips to the list price the moment
 * the launch discount ends, even in a tab left open across the deadline.
 */
export function PriceProvider({
  children,
  serverLaunch,
}: {
  children: ReactNode;
  serverLaunch: boolean;
}) {
  const [launch, setLaunch] = useState(serverLaunch);

  useEffect(() => {
    setLaunch(isLaunchPrice());
    const wait = LAUNCH_ENDS_AT - Date.now() + 1000;
    if (wait <= 0 || wait > MAX_TIMEOUT) {
      return;
    }
    const timer = setTimeout(() => setLaunch(isLaunchPrice()), wait);
    return () => clearTimeout(timer);
  }, []);

  return (
    <LaunchContext.Provider value={launch}>{children}</LaunchContext.Provider>
  );
}

/** The price now: whether the launch price applies, what to pay, the list. */
export function usePrice() {
  const fromProvider = useContext(LaunchContext);
  // Outside the provider, fall back to the clock (no server HTML to match).
  const launch = fromProvider ?? isLaunchPrice();
  return {
    launch,
    list: LIST_PRICE,
    price: launch ? LAUNCH_PRICE : LIST_PRICE,
  };
}
