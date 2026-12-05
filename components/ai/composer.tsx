"use client";

import { useCallback, useRef, useState } from "react";
import { ArrowUp, File02, Paperclip, XClose } from "@untitledui/icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const COMPOSER_RING =
  "shadow-[0_0_0_1px_rgb(0_0_0/0.07),0_0_10px_2px_rgb(0_0_0/0.07)] " +
  "dark:shadow-[0_0_0_1px_rgb(255_255_255/0.12),0_0_12px_2px_rgb(0_0_0/0.5)]";

export const COMPOSER_SHELL_DENSE =
  "w-full rounded-full bg-background px-2.5 py-1 " + COMPOSER_RING;

export const COMPOSER_ROW =
  "flex items-center gap-1 in-data-[expanded=true]:items-end";

export const COMPOSER_TEXTAREA_DENSE =
  "text-sm/[1.55] max-h-44 min-h-[1.3rem] flex-1 resize-none self-center " +
  "bg-transparent px-1.5 py-1 text-primary-text outline-none " +
  "placeholder:text-tertiary-text in-data-[expanded=true]:self-end";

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

export interface StagedFile {
  key: string;
  file: File;
}

export function useStagedFiles() {
  const [staged, setStaged] = useState<StagedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const idRef = useRef(0);
  const depthRef = useRef(0);

  const add = useCallback((files: FileList | File[] | null | undefined) => {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    setStaged((prev) => [
      ...prev,
      ...list.map((file) => ({ key: `f-${idRef.current++}`, file })),
    ]);
  }, []);

  const remove = useCallback((key: string) => {
    setStaged((prev) => prev.filter((s) => s.key !== key));
  }, []);

  const clear = useCallback(() => setStaged([]), []);

  const dropProps = {
    onDragEnter: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      depthRef.current += 1;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      depthRef.current -= 1;
      if (depthRef.current <= 0) {
        depthRef.current = 0;
        setDragging(false);
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      depthRef.current = 0;
      setDragging(false);
      add(e.dataTransfer.files);
    },
    onPaste: (e: React.ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length === 0) return;
      if (e.clipboardData.getData("text/plain").trim()) return;
      e.preventDefault();
      add(files);
    },
  };

  return { staged, add, remove, clear, dragging, dropProps };
}

export interface ChipItem {
  key: string;
  name: string;
  kind: "kb" | "disk";
}

export function AttachmentChips({
  items,
  onRemove,
  className,
}: {
  items: ChipItem[];
  onRemove: (key: string) => void;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <div className={cn("mb-2 flex flex-wrap gap-1.5", className)}>
      {items.map((item) => (
        <span
          key={item.key}
          className="ty-caption flex items-center gap-1 rounded-md bg-background-subtle py-1 pr-1 pl-2 text-primary-text"
        >
          {item.kind === "kb" ? (
            <File02 className="size-3.5 text-tertiary-text" strokeWidth={1.6} />
          ) : (
            <Paperclip
              className="size-3.5 text-tertiary-text"
              strokeWidth={1.6}
            />
          )}
          <span className="max-w-[180px] truncate">{item.name}</span>
          <button
            type="button"
            aria-label="Remove attachment"
            onClick={() => onRemove(item.key)}
            className="rounded p-0.5 text-tertiary-text hover:bg-background-hover hover:text-primary-text"
          >
            <XClose className="size-3" strokeWidth={1.6} />
          </button>
        </span>
      ))}
    </div>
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
