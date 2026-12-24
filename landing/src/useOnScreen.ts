import { useEffect, useState, type RefObject } from "react";

export function useOnScreen(ref: RefObject<Element | null>, threshold = 0) {
  const [isOnScreen, setIsOnScreen] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setIsOnScreen(entry.isIntersecting), { threshold });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [ref, threshold]);

  return isOnScreen;
}
