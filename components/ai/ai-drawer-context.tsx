"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

const MIN_WIDTH = 320;
const MAX_WIDTH = 680;
const DEFAULT_WIDTH = 400;

interface AiDrawerContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  width: number;
  setWidth: (width: number) => void;
}

const AiDrawerContext = createContext<AiDrawerContextValue | null>(null);

export function AiDrawerProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [width, setWidthState] = useState(DEFAULT_WIDTH);

  const toggle = useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  const setWidth = useCallback((next: number) => {
    setWidthState(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, next)));
  }, []);

  const value = useMemo(
    () => ({ open, setOpen, toggle, width, setWidth }),
    [open, toggle, width, setWidth]
  );

  return (
    <AiDrawerContext.Provider value={value}>
      {children}
    </AiDrawerContext.Provider>
  );
}

export function useAiDrawer(): AiDrawerContextValue {
  const ctx = useContext(AiDrawerContext);
  if (!ctx) {
    throw new Error("useAiDrawer must be used within an AiDrawerProvider.");
  }
  return ctx;
}
