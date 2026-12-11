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
  getModelChoiceMeta,
  isModelChoice,
  type ModelChoice,
} from "@/lib/ai/model-choice";
import { cn } from "@/lib/utils";

export function ModelPicker({
  value,
  onChange,
  dense = false,
  disabled = false,
  className,
}: {
  value: ModelChoice;
  onChange: (choice: ModelChoice) => void;
  dense?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const current = getModelChoiceMeta(value);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            disabled={disabled}
            title={current.subtitle}
            aria-label={`Model: ${current.label} (${current.modelName})`}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 text-tertiary-text outline-none hover:bg-background-hover hover:text-primary-text focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
              dense ? "h-7 text-xs" : "h-9 text-sm",
              className
            )}
          />
        }
      >
        <span>{current.label}</span>
        <ChevronDown className="size-3.5" strokeWidth={1.6} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Orion Model
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) => {
              if (isModelChoice(next) && next !== value) onChange(next);
            }}
          >
            {MODEL_CHOICES.map((c) => (
              <DropdownMenuRadioItem
                key={c.id}
                value={c.id}
                className="items-start py-2"
              >
                <div className="flex min-w-0 flex-col">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-foreground">
                      {c.label}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {c.modelName}
                    </span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {c.description}
                  </span>
                </div>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
