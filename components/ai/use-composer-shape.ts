"use client";

import { animate, useMotionValue, useTransform } from "framer-motion";
import { useEffect, useRef, type RefObject } from "react";

const EXPANDED_RADIUS_PX = 16;
const EXPANDED_PAD_Y_PX = 4;

const SHAPE_EASE = {
  duration: 0.24,
  ease: [0.32, 0.72, 0, 1],
} as const;

type Metrics = {
  oneLine: number;
  lineHeight: number;
  restRadius: number;
  restPadY: number;
  target: number;
  forcedTo: number;
  ready: boolean;
  el: HTMLTextAreaElement | null;
  shell: HTMLDivElement | null;
};

/**
 * Auto-grows an Orion composer's textarea and unrolls its shell from a pill
 * into a rounded rectangle as the text wraps (ported 1:1 from Wildcat).
 */
export function useComposerShape({
  textareaRef,
  shellRef,
  value,
  maxHeight,
  forceExpanded = false,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  shellRef: RefObject<HTMLDivElement | null>;
  value: string;
  maxHeight: number;
  forceExpanded?: boolean;
}): void {
  const height = useMotionValue(0);
  const forced = useMotionValue(0);
  const metrics = useRef<Metrics>({
    oneLine: 0,
    lineHeight: 0,
    restRadius: 9999,
    restPadY: 0,
    target: 0,
    forcedTo: 0,
    ready: false,
    el: null,
    shell: null,
  });
  const passRef = useRef(0);

  const progress = useTransform<number, number>([height, forced], ([h, f]) => {
    const m = metrics.current;
    if (!m.ready) return f;
    const grown = m.lineHeight > 0 ? (h - m.oneLine) / m.lineHeight : 0;
    return Math.min(1, Math.max(f, Math.max(0, grown)));
  });

  const radius = useTransform(
    progress,
    (t) =>
      metrics.current.restRadius +
      (EXPANDED_RADIUS_PX - metrics.current.restRadius) * t
  );

  const padY = useTransform(
    progress,
    (t) => metrics.current.restPadY + EXPANDED_PAD_Y_PX * t
  );

  useEffect(() => {
    const stopHeight = height.on("change", (v) => {
      const el = textareaRef.current;
      if (el) el.style.height = `${v}px`;
    });
    const stopRadius = radius.on("change", (v) => {
      const shell = shellRef.current;
      if (shell) shell.style.borderRadius = `${v}px`;
    });
    const stopPad = padY.on("change", (v) => {
      const shell = shellRef.current;
      if (!shell) return;
      shell.style.paddingTop = `${v}px`;
      shell.style.paddingBottom = `${v}px`;
    });
    return () => {
      stopHeight();
      stopRadius();
      stopPad();
    };
  }, [textareaRef, shellRef, height, radius, padY]);

  useEffect(() => {
    const el = textareaRef.current;
    const shell = shellRef.current;
    if (!el || !shell) return;

    const cs = getComputedStyle(el);
    const lineHeight = Number.parseFloat(cs.lineHeight) || 20;
    const padding =
      (Number.parseFloat(cs.paddingTop) || 0) +
      (Number.parseFloat(cs.paddingBottom) || 0);
    const oneLine = lineHeight + padding;

    let natural = el.scrollHeight;
    if (natural <= el.clientHeight + 0.5) {
      const held = el.style.height;
      el.style.height = "auto";
      natural = el.scrollHeight;
      el.style.height = held;
    }

    const target = Math.min(natural, maxHeight);
    const grownBy = Math.max(0, el.offsetHeight - oneLine);
    const openedBy = 2 * Math.max(0, padY.get() - metrics.current.restPadY);
    const restRadius = Math.max(
      0,
      (shell.offsetHeight - grownBy - openedBy) / 2
    );

    const m = metrics.current;
    const first = !m.ready || m.el !== el || m.shell !== shell;
    m.oneLine = oneLine;
    m.lineHeight = lineHeight;
    m.restRadius = restRadius;
    if (first) {
      m.restPadY =
        Number.parseFloat(getComputedStyle(shell).paddingTop) || 0;
    }
    m.ready = true;
    m.el = el;
    m.shell = shell;

    const capped = natural > maxHeight;
    const retarget = Math.abs(target - m.target) > 0.5;
    const pass = ++passRef.current;

    if (first) {
      el.style.overflowY = capped ? "auto" : "hidden";
      height.jump(target);
      el.style.height = `${target}px`;
      shell.style.borderRadius = `${restRadius}px`;
      shell.style.paddingTop = `${m.restPadY}px`;
      shell.style.paddingBottom = `${m.restPadY}px`;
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

    const wrapped = natural > lineHeight * 1.5 + padding;
    const open = wrapped || forceExpanded;

    const wantForced = forceExpanded ? 1 : 0;
    if (first) forced.jump(wantForced);
    else if (wantForced !== m.forcedTo) animate(forced, wantForced, SHAPE_EASE);

    m.target = target;
    m.forcedTo = wantForced;
    shell.dataset.expanded = String(open);
  }, [
    textareaRef,
    shellRef,
    value,
    maxHeight,
    forceExpanded,
    height,
    forced,
    radius,
    padY,
  ]);
}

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
