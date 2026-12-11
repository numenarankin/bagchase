"use client";

import { animate, useMotionValue } from "framer-motion";
import { useEffect, useRef, type RefObject } from "react";

const SHAPE_EASE = {
  duration: 0.24,
  ease: [0.32, 0.72, 0, 1],
} as const;

/**
 * Auto-grows a textarea smoothly from its resting `rows` height up to
 * `maxHeight`, for composers whose shell stays a fixed rounded rectangle.
 */
export function useTextareaAutoGrow({
  textareaRef,
  value,
  maxHeight,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  maxHeight: number;
}): void {
  const height = useMotionValue(0);
  const metrics = useRef<{
    target: number;
    ready: boolean;
    el: HTMLTextAreaElement | null;
  }>({
    target: 0,
    ready: false,
    el: null,
  });
  const passRef = useRef(0);

  useEffect(() => {
    const stopHeight = height.on("change", (v) => {
      const el = textareaRef.current;
      if (el) el.style.height = `${v}px`;
    });
    return () => {
      stopHeight();
    };
  }, [textareaRef, height]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;

    let natural = el.scrollHeight;
    if (natural <= el.clientHeight + 0.5) {
      const held = el.style.height;
      el.style.height = "auto";
      natural = el.scrollHeight;
      el.style.height = held;
    }

    const target = Math.min(natural, maxHeight);
    const m = metrics.current;
    const first = !m.ready || m.el !== el;
    m.ready = true;
    m.el = el;

    const capped = natural > maxHeight;
    const retarget = Math.abs(target - m.target) > 0.5;
    const pass = ++passRef.current;

    if (first) {
      el.style.overflowY = capped ? "auto" : "hidden";
      height.jump(target);
      el.style.height = `${target}px`;
    } else if (retarget) {
      el.style.overflowY = "hidden";
      if (!capped) el.scrollTop = 0;
      animate(height, target, {
        ...SHAPE_EASE,
        onComplete: () => {
          if (passRef.current !== pass || metrics.current.el !== el) return;
          if (!capped) return;
          el.style.overflowY = "auto";
          el.scrollTop = el.scrollHeight;
        },
      });
    } else if (capped) {
      el.style.overflowY = "auto";
    }

    m.target = target;
  }, [textareaRef, value, maxHeight, height]);
}
