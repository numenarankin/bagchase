"use client";

import { ChevronDown } from "@untitledui/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MODEL_CHOICES,
  isModelChoice,
  modelChoiceLabel,
  type ModelChoice,
} from "@/lib/ai/model-choice";
import { cn } from "@/lib/utils";

export function ModelPicker({
  value,
  onChange,
  dense = false,
  className,
}: {
  value: ModelChoice;
  onChange: (choice: ModelChoice) => void;
  dense?: boolean;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={`Model: ${modelChoiceLabel(value)}`}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 text-tertiary-text outline-none hover:bg-background-hover hover:text-primary-text focus-visible:ring-2 focus-visible:ring-ring",
              dense ? "h-8 text-xs" : "h-10 text-sm",
              className
            )}
          />
        }
      >
        {modelChoiceLabel(value)}
        <ChevronDown className="size-3.5" strokeWidth={1.6} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-36">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Model</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) => {
              if (isModelChoice(next) && next !== value) onChange(next);
            }}
          >
            {MODEL_CHOICES.map((c) => (
              <DropdownMenuRadioItem key={c.id} value={c.id}>
                {c.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
