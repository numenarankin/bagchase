import "server-only";

import {
  createOpenRouter,
  type OpenRouterChatSettings,
  type OpenRouterEmbeddingSettings,
  type OpenRouterProvider,
} from "@openrouter/ai-sdk-provider";
import {
  embed,
  generateObject,
  generateText,
  streamText,
  type ModelMessage,
} from "ai";
import type { z } from "zod";
import type { ModelChoice } from "@/lib/ai/model-choice";
import { EnvNotConfiguredError, getEnv } from "@/lib/env";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";

export type OpenRouterReasoningEffort =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high";

export interface OpenRouterModelOptions {
  /**
   * Enforce Zero Data Retention (`provider: { data_collection: "deny" }`).
   * MUST be `true` for all Gmail-grounded, contact, and personal resume calls.
   * Defaults to `true`.
   */
  zdr?: boolean;
  /** Optional BYOK override key; defaults to `OPENROUTER_API_KEY`. */
  apiKey?: string;
  /** Optional end-user identifier for OpenRouter abuse telemetry. */
  user?: string;
  /**
   * Reasoning effort budget for OpenRouter chat models (`fast`, `balanced`, `deep`).
   * Defaults to `"low"` so reasoning models do not starve output tokens.
   */
  reasoningEffort?: OpenRouterReasoningEffort;
}

export interface AiUsageLogInput {
  userId?: string | null;
  feature: string;
  modelTier: ModelChoice | "embedding";
  modelId: string;
  zdrEnforced: boolean;
  promptTokens?: number | null;
  completionTokens?: number | null;
  estimatedCostUsd?: number | null;
  latencyMs?: number | null;
}

export const OPENROUTER_MODELS = {
  fast: "z-ai/glm-5.3",
  balanced: "google/gemini-4-hydrogen",
  deep: "google/gemini-4-neon",
  embedding: "openai/text-embedding-3-small",
} as const;

/**
 * Resolves a BagChase model tier (`fast` | `balanced` | `deep`) to its
 * hardcoded OpenRouter model slug.
 */
export function resolveModelId(tier: ModelChoice): string {
  switch (tier) {
    case "fast":
      return OPENROUTER_MODELS.fast;
    case "deep":
      return OPENROUTER_MODELS.deep;
    case "balanced":
    default:
      return OPENROUTER_MODELS.balanced;
  }
}

export function resolveEmbeddingModelId(): string {
  return OPENROUTER_MODELS.embedding;
}

/**
 * Lazily instantiates an OpenRouter AI SDK provider.
 * Throws `EnvNotConfiguredError` (503) at call time if `OPENROUTER_API_KEY` is missing.
 */
export function getOpenRouterProvider(apiKeyOverride?: string): OpenRouterProvider {
  const env = getEnv();
  const apiKey = apiKeyOverride?.trim() || env.openrouterApiKey;
  if (!apiKey) {
    throw new EnvNotConfiguredError(["OPENROUTER_API_KEY"], "OpenRouter client");
  }

  return createOpenRouter({
    apiKey,
    compatibility: "strict",
    appName: "BagChase",
    appUrl: env.appUrl,
  });
}

/**
 * Returns an OpenRouter chat language model configured with optional ZDR
 * (`provider: { data_collection: "deny" }`). Defaults to `zdr: true`.
 */
export function getOpenRouterModel(
  tier: ModelChoice,
  options: OpenRouterModelOptions = {}
) {
  const zdr = options.zdr ?? true;
  const provider = getOpenRouterProvider(options.apiKey);
  const modelId = resolveModelId(tier);

  const settings: OpenRouterChatSettings = {
    reasoning: {
      effort: options.reasoningEffort ?? "low",
    },
    ...(options.user ? { user: options.user } : {}),
    ...(zdr
      ? {
          provider: {
            data_collection: "deny",
          },
        }
      : {}),
  };

  return {
    model: provider.chat(modelId, settings),
    modelId,
    tier,
    zdrEnforced: zdr,
  };
}

/**
 * Logs OpenRouter call metrics to `ai_usage_logs` non-fatally.
 * Never throws or interrupts user requests if logging fails or DB is unconfigured.
 */
export async function logAiUsage(entry: AiUsageLogInput): Promise<void> {
  const admin = tryCreateAdminSupabaseClient();
  if (!admin) return;

  try {
    await admin.from("ai_usage_logs").insert({
      user_id: entry.userId ?? null,
      feature: entry.feature,
      model_tier: entry.modelTier,
      model_id: entry.modelId,
      zdr_enforced: entry.zdrEnforced,
      prompt_tokens: entry.promptTokens ?? null,
      completion_tokens: entry.completionTokens ?? null,
      estimated_cost_usd: entry.estimatedCostUsd ?? null,
      latency_ms: entry.latencyMs ?? null,
    });
  } catch {
    // Usage telemetry must never break primary AI workflows.
  }
}

export interface GenerateTextHelperParams extends OpenRouterModelOptions {
  tier?: ModelChoice;
  feature: string;
  userId?: string | null;
  system?: string;
  prompt?: string;
  messages?: ModelMessage[];
  temperature?: number;
  maxOutputTokens?: number;
}

/**
 * Non-streaming OpenRouter text completion with ZDR & automatic usage logging.
 */
export async function generateOpenRouterText(params: GenerateTextHelperParams) {
  const tier = params.tier ?? "balanced";
  const { model, modelId, zdrEnforced } = getOpenRouterModel(tier, params);
  const startedAt = Date.now();

  const baseArgs = {
    model,
    system: params.system,
    temperature: params.temperature,
    maxOutputTokens: params.maxOutputTokens,
  };

  const result = params.messages
    ? await generateText({ ...baseArgs, messages: params.messages })
    : await generateText({ ...baseArgs, prompt: params.prompt ?? "" });

  void logAiUsage({
    userId: params.userId,
    feature: params.feature,
    modelTier: tier,
    modelId,
    zdrEnforced,
    promptTokens: result.usage?.inputTokens ?? null,
    completionTokens: result.usage?.outputTokens ?? null,
    latencyMs: Date.now() - startedAt,
  });

  // NOTE: In AI SDK v7, `.text`, `.usage`, `.finishReason`, `.response`,
  // `.toolCalls`, `.toolResults`, `.steps`, and `.warnings` are prototype getters
  // on the result instance. Do NOT spread `{ ...result }` or they become undefined!
  return {
    text: result.text,
    usage: result.usage,
    finishReason: result.finishReason,
    response: result.response,
    toolCalls: result.toolCalls,
    toolResults: result.toolResults,
    steps: result.steps,
    warnings: result.warnings,
    modelId,
    zdrEnforced,
  };
}

/**
 * Streaming OpenRouter text completion with ZDR & finish usage logging.
 */
export function streamOpenRouterText(params: GenerateTextHelperParams) {
  const tier = params.tier ?? "balanced";
  const { model, modelId, zdrEnforced } = getOpenRouterModel(tier, params);
  const startedAt = Date.now();

  const onFinish = async ({
    usage,
  }: {
    usage?: { inputTokens?: number; outputTokens?: number };
  }) => {
    await logAiUsage({
      userId: params.userId,
      feature: params.feature,
      modelTier: tier,
      modelId,
      zdrEnforced,
      promptTokens: usage?.inputTokens ?? null,
      completionTokens: usage?.outputTokens ?? null,
      latencyMs: Date.now() - startedAt,
    });
  };

  const baseArgs = {
    model,
    system: params.system,
    temperature: params.temperature,
    maxOutputTokens: params.maxOutputTokens,
    onFinish,
  };

  const stream = params.messages
    ? streamText({ ...baseArgs, messages: params.messages })
    : streamText({ ...baseArgs, prompt: params.prompt ?? "" });

  return {
    stream,
    modelId,
    zdrEnforced,
  };
}

export interface GenerateStructuredJsonParams<TSchema extends z.ZodType>
  extends OpenRouterModelOptions {
  tier?: ModelChoice;
  feature: string;
  userId?: string | null;
  schema: TSchema;
  schemaName?: string;
  system?: string;
  prompt: string;
  temperature?: number;
  maxOutputTokens?: number;
}

/**
 * Structured JSON generation validated by Zod via OpenRouter with ZDR & usage logging.
 */
export async function generateStructuredJson<TSchema extends z.ZodType>(
  params: GenerateStructuredJsonParams<TSchema>
): Promise<{
  object: z.infer<TSchema>;
  modelId: string;
  zdrEnforced: boolean;
}> {
  const tier = params.tier ?? "fast";
  const { model, modelId, zdrEnforced } = getOpenRouterModel(tier, params);
  const startedAt = Date.now();

  const result = await generateObject({
    model,
    schema: params.schema,
    schemaName: params.schemaName,
    system: params.system,
    prompt: params.prompt,
    temperature: params.temperature ?? 0.2,
    maxOutputTokens: params.maxOutputTokens,
  });

  void logAiUsage({
    userId: params.userId,
    feature: params.feature,
    modelTier: tier,
    modelId,
    zdrEnforced,
    promptTokens: result.usage?.inputTokens ?? null,
    completionTokens: result.usage?.outputTokens ?? null,
    latencyMs: Date.now() - startedAt,
  });

  return {
    object: result.object as z.infer<TSchema>,
    modelId,
    zdrEnforced,
  };
}

export interface GenerateEmbeddingOptions extends OpenRouterModelOptions {
  userId?: string | null;
  feature?: string;
}

/**
 * Generates a 1536-dimensional embedding vector via OpenRouter (`openai/text-embedding-3-small`)
 * for pgvector storage and nearest-neighbor retrieval.
 */
export async function generateEmbedding(
  input: string,
  options: GenerateEmbeddingOptions = {}
): Promise<number[]> {
  const cleaned = input.trim();
  if (!cleaned) {
    throw new Error("Cannot generate embedding for empty text.");
  }

  const zdr = options.zdr ?? true;
  const provider = getOpenRouterProvider(options.apiKey);
  const modelId = resolveEmbeddingModelId();
  const startedAt = Date.now();

  const settings: OpenRouterEmbeddingSettings = {
    ...(options.user ? { user: options.user } : {}),
    ...(zdr
      ? {
          provider: {
            data_collection: "deny",
          },
        }
      : {}),
  };

  const result = await embed({
    model: provider.textEmbeddingModel(modelId, settings),
    value: cleaned.slice(0, 24000),
  });

  void logAiUsage({
    userId: options.userId,
    feature: options.feature ?? "embedding",
    modelTier: "embedding",
    modelId,
    zdrEnforced: zdr,
    promptTokens: result.usage?.tokens ?? null,
    completionTokens: 0,
    latencyMs: Date.now() - startedAt,
  });

  return result.embedding;
}

/**
 * Formats a numeric vector as a Postgres `pgvector` literal string `[0.1,0.2,...]`.
 */
export function toPgVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(",")}]`;
}
