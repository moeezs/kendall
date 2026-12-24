export const prefersLessMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

export type Point = { x: number; y: number };

export function centerOf(element: Element): Point {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

// After an abort the promise never settles, so the function awaiting it stops there.
export function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return;
    const timer = setTimeout(resolve, prefersLessMotion ? 0 : ms);
    signal.addEventListener("abort", () => clearTimeout(timer));
  });
}

export async function typeText(
  text: string,
  msPerLetter: number,
  setLength: (length: number) => void,
  signal: AbortSignal,
) {
  for (let length = 1; length <= text.length; length++) {
    setLength(length);
    await wait(msPerLetter, signal);
  }
}
