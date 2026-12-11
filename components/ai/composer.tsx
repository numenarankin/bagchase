"use client";

import { ArrowUp } from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const COMPOSER_RING =
  "shadow-[0_0_0_1px_rgb(0_0_0/0.07),0_0_10px_2px_rgb(0_0_0/0.07)] " +
  "dark:shadow-[0_0_0_1px_rgb(255_255_255/0.12),0_0_12px_2px_rgb(0_0_0/0.5)]";

export function SendButton({
  onClick,
  disabled,
  label = "Send",
  dense = false,
  className,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  label?: string;
  dense?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      size="icon"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        dense
          ? "size-8 shrink-0 rounded-full [&_svg:not([class*='size-'])]:size-4"
          : "size-10 shrink-0 rounded-full [&_svg:not([class*='size-'])]:size-5",
        className
      )}
    >
      {children ?? <ArrowUp strokeWidth={2} />}
    </Button>
  );
}

export function DropOverlay({ label = "Drop to attach" }: { label?: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-background/80 p-3">
      <div className="ty-body-2 flex w-full items-center justify-center rounded-xl border-2 border-dashed border-data-accent px-4 py-6 text-center font-medium text-primary-text">
        {label}
      </div>
    </div>
  );
}
