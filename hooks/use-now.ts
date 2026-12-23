import { useSyncExternalStore } from "react";

const MINUTE = 60_000;
function subscribe(onChange: () => void) {
  const timer = setInterval(onChange, MINUTE);
  return () => clearInterval(timer);
}

/** The time, by the minute, so that a page left open for days still notices that something is out of date. 0 on the server. */
export function useNow() {
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / MINUTE) * MINUTE, () => 0);
}
