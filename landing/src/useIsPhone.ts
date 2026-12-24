import { useSyncExternalStore } from "react";

const phoneQuery = matchMedia("(max-width: 720px)");

function subscribe(onChange: () => void) {
  phoneQuery.addEventListener("change", onChange);
  return () => phoneQuery.removeEventListener("change", onChange);
}

export function useIsPhone() {
  return useSyncExternalStore(subscribe, () => phoneQuery.matches);
}
