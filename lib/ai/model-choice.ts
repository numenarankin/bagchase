export const MODEL_CHOICES = [
  {
    id: "fast",
    label: "Fast",
    modelName: "GLM 5.3",
    description: "Research & quick lookups",
    subtitle: "GLM 5.3 · Research & quick lookups",
  },
  {
    id: "balanced",
    label: "Balanced",
    modelName: "Gemini 4 Hydrogen",
    description: "Default chat & scoring",
    subtitle: "Gemini 4 Hydrogen · Default chat & scoring",
  },
  {
    id: "deep",
    label: "Deep",
    modelName: "Gemini 4 Neon",
    description: "Drafting & deep strategy",
    subtitle: "Gemini 4 Neon · Drafting & deep strategy",
  },
] as const;

export type ModelChoice = (typeof MODEL_CHOICES)[number]["id"];
export type ModelChoiceMeta = (typeof MODEL_CHOICES)[number];

export const DEFAULT_MODEL_CHOICE: ModelChoice = "balanced";

export function isModelChoice(value: unknown): value is ModelChoice {
  return MODEL_CHOICES.some((c) => c.id === value);
}

export function getModelChoiceMeta(choice: ModelChoice): ModelChoiceMeta {
  return MODEL_CHOICES.find((c) => c.id === choice) ?? MODEL_CHOICES[1];
}

export function modelChoiceLabel(choice: ModelChoice): string {
  return getModelChoiceMeta(choice).label;
}

export function modelChoiceSubtitle(choice: ModelChoice): string {
  return getModelChoiceMeta(choice).subtitle;
}
