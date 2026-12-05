"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Paperclip, XClose } from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { ModelPicker } from "@/components/ai/model-picker";
import { useComposerShape } from "@/components/ai/use-composer-shape";
import {
  AttachmentChips,
  COMPOSER_ROW,
  COMPOSER_SHELL_DENSE,
  COMPOSER_TEXTAREA_DENSE,
  DropOverlay,
  SendButton,
  useStagedFiles,
} from "@/components/ai/composer";
import {
  DEFAULT_MODEL_CHOICE,
  type ModelChoice,
} from "@/lib/ai/model-choice";

interface DrawerMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachments?: string[];
  createdAt: number;
}

const CHAT_BODY_CLASS = "text-[13px] leading-relaxed whitespace-pre-wrap";

function formatMessageTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function cnTime(role: "user" | "assistant"): string {
  return `px-0.5 text-[11px] tabular-nums text-muted-foreground/60 ${
    role === "user" ? "self-end" : "self-start"
  }`;
}

export function ChatPanel({
  onClose,
  greeting,
}: {
  onClose?: () => void;
  greeting?: React.ReactNode;
}) {
  const [modelChoice, setModelChoice] =
    useState<ModelChoice>(DEFAULT_MODEL_CHOICE);
  const [messages, setMessages] = useState<DrawerMessage[]>([]);
  const [input, setInput] = useState("");
  const seqRef = useRef(1);

  const {
    staged,
    remove: removeStaged,
    clear: clearStaged,
    dragging,
    dropProps,
  } = useStagedFiles();

  const scrollerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composerShellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useComposerShape({
    textareaRef,
    shellRef: composerShellRef,
    value: input,
    maxHeight: 208,
    forceExpanded: staged.length > 0,
  });

  const hasDraft = input.trim().length > 0 || staged.length > 0;

  function handleSend() {
    const text = input.trim();
    if (!hasDraft) return;
    const now = Date.now();
    const userMsg: DrawerMessage = {
      id: `d-${seqRef.current++}`,
      role: "user",
      text,
      attachments: staged.map((s) => s.file.name),
      createdAt: now,
    };
    const replyMsg: DrawerMessage = {
      id: `d-${seqRef.current++}`,
      role: "assistant",
      text: "UI preview mode — Orion backend is not connected yet.",
      createdAt: now + 1,
    };
    setMessages((prev) => [...prev, userMsg, replyMsg]);
    setInput("");
    clearStaged();
  }

  return (
    <div
      {...dropProps}
      className="relative flex h-full min-h-0 flex-col bg-background-surface"
    >
      {dragging && <DropOverlay />}

      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
        <SparkleIcon className="size-4 text-data-accent" />
        <span className="ty-body-1 font-medium text-primary-text">Orion</span>
        <span className="ty-caption rounded-full bg-background-subtle px-1.5 py-0.5 text-tertiary-text">
          AI
        </span>
        {onClose && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Close Orion"
            onClick={onClose}
            className="ml-auto"
          >
            <XClose strokeWidth={1.6} />
          </Button>
        )}
      </header>

      <div
        ref={scrollerRef}
        className="quiet-scrollbar min-h-0 flex-1 overflow-y-auto px-6 py-4"
      >
        <div className="flex flex-col gap-4">
          {messages.length === 0 && (
            <div className="flex justify-start">
              <div className="ty-body-2 max-w-[85%] rounded-2xl bg-background-subtle px-3.5 py-2 text-primary-text">
                {greeting ?? (
                  <>
                    Hi, I&apos;m <strong>Orion</strong>. Ask me about roles in
                    your inbox, tailoring a resume, drafting a cover letter, or
                    finding warm paths.
                  </>
                )}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className="flex flex-col gap-2">
              {m.role === "user" ? (
                <>
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5 self-end">
                      {m.attachments.map((name, i) => (
                        <span
                          key={i}
                          className="ty-caption flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-primary-text"
                        >
                          <Paperclip
                            className="size-3.5 text-tertiary-text"
                            strokeWidth={1.6}
                          />
                          <span className="max-w-[180px] truncate">{name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {m.text && (
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl bg-background-subtle px-3.5 py-2 text-primary-text">
                        <div className={CHAT_BODY_CLASS}>{m.text}</div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.24, ease: "linear" }}
                  className="w-full text-primary-text"
                >
                  <div className={CHAT_BODY_CLASS}>{m.text}</div>
                </motion.div>
              )}

              <time
                dateTime={new Date(m.createdAt).toISOString()}
                className={cnTime(m.role)}
              >
                {formatMessageTime(m.createdAt)}
              </time>
            </div>
          ))}
        </div>
      </div>

      <div className="shrink-0 p-3 pb-5">
        <div ref={composerShellRef} className={COMPOSER_SHELL_DENSE}>
          <AttachmentChips
            items={staged.map((s) => ({
              key: s.key,
              name: s.file.name,
              kind: "disk" as const,
            }))}
            onRemove={removeStaged}
            className="px-1"
          />
          <div className={COMPOSER_ROW}>
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              rows={1}
              placeholder="Ask Orion…"
              className={COMPOSER_TEXTAREA_DENSE}
            />
            <ModelPicker dense value={modelChoice} onChange={setModelChoice} />
            <SendButton dense onClick={handleSend} disabled={!hasDraft} />
          </div>
        </div>
      </div>
    </div>
  );
}
