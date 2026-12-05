export const MODEL_CHOICES = [
  { id: "fast", label: "Fast" },
  { id: "balanced", label: "Balanced" },
  { id: "deep", label: "Deep" },
] as const;

export type ModelChoice = (typeof MODEL_CHOICES)[number]["id"];

export const DEFAULT_MODEL_CHOICE: ModelChoice = "balanced";

export function isModelChoice(value: unknown): value is ModelChoice {
  return MODEL_CHOICES.some((c) => c.id === value);
}

export function modelChoiceLabel(choice: ModelChoice): string {
  return MODEL_CHOICES.find((c) => c.id === choice)!.label;
}
