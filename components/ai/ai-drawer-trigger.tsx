"use client";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SparkleIcon } from "@/components/ai/sparkle-icon";
import { useAiDrawer } from "@/components/ai/ai-drawer-context";

export function AiDrawerTrigger() {
  const { open, toggle } = useAiDrawer();

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            aria-label="Toggle AI assistant"
            aria-pressed={open}
            size="icon-sm"
            variant="outline"
            onClick={toggle}
          />
        }
      >
        <SparkleIcon className={cn("size-3.5", open && "text-primary")} />
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        Chat with Orion
      </TooltipContent>
    </Tooltip>
  );
}
