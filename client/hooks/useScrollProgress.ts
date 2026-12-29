"use client";

import { useEffect, type RefObject } from "react";

/**
 * Writes scroll progress (0 to 1) to the CSS variable --p on an element, and eases towards it so
 * that a mouse wheel notch does not jump. CSS animations read the variable, so React never renders
 * while scrolling. People who prefer reduced motion get the finished state (1).
 */
export function useScrollProgress(
  ref: RefObject<HTMLElement | null>,
  measure: (rect: DOMRect, viewportHeight: number) => number,
  onChange?: (progress: number) => void
) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let current = -1;

    const apply = (value: number) => {
      current = value;
      element.style.setProperty("--p", value.toFixed(4));
      onChange?.(value);
    };
    const step = () => {
      frame = 0;
      const target = reduced.matches ? 1 : Math.min(1, Math.max(0, measure(element.getBoundingClientRect(), window.innerHeight)));
      const distance = target - current;
      if (current < 0 || Math.abs(distance) < 0.0008) {
        if (current !== target) apply(target);
        return;
      }
      apply(current + distance * 0.16);
      frame = requestAnimationFrame(step);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(step);
    };

    step();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    reduced.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduced.removeEventListener("change", schedule);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the callbacks are constant for a page
  }, [ref]);
}
