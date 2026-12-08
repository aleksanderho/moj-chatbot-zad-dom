import "server-only";
import { generateText as sdkGenerateText, generateImage as sdkGenerateImage, embed as sdkEmbed, embedMany as sdkEmbedMany, stepCountIs } from "ai";
import { usageRequest } from "./usage-context.ts";
import { startModelUsage, UsageLimitError } from "./rate-limit.ts";
import { getSupabase } from "./supabase.ts";

type Usage = { inputTokens?: number; outputTokens?: number };
const tokenCount = (value: number | undefined) => Number.isSafeInteger(value) && value! >= 0 ? value! : null;

// withUser installs a request-local context. Standalone jobs use the raw SDK;
// helper-level unit tests can execute without a user request.
export async function modelUsage(model: string, operation: string, request = usageRequest()) {
  const row = request ? await startModelUsage(request, `${new URL(request.url).pathname}:${operation}`, model) : null;
  let input: number | undefined, output: number | undefined;
  let steps = 0;
  let failure: UsageLimitError | undefined;
  async function finish(usage: Usage, modelId?: string) {
    if (!row) return;
    try {
      const { data, error } = await getSupabase().from("api_usage").update({
        model: modelId?.trim() || model,
        input_tokens: tokenCount(usage.inputTokens), output_tokens: tokenCount(usage.outputTokens),
      }).eq("id", row.id).eq("user_id", row.userId).select("id").abortSignal(AbortSignal.timeout(10000)).single();
      if (error || !data) throw new Error("Usage unavailable");
    } catch {
      const message = "Nie udało się zapisać zużycia tokenów. Spróbuj ponownie za chwilę.";
      failure = new UsageLimitError(Response.json({ error: message }, { status: 503, headers: { "Cache-Control": "private, no-store" } }), message);
      throw failure;
    }
  }
  return {
    finish,
    get failed() { return Boolean(failure); },
    assertRecorded() { if (failure) throw failure; },
    async step(event: { usage: Usage; response: { modelId?: string } }) {
      // Preserve actual usage from completed steps even on cancellation/failure.
      // The final onFinish replaces these sums with SDK totalUsage.
      input = steps === 0 ? event.usage.inputTokens : input === undefined || event.usage.inputTokens === undefined ? undefined : input + event.usage.inputTokens;
      output = steps === 0 ? event.usage.outputTokens : output === undefined || event.usage.outputTokens === undefined ? undefined : output + event.usage.outputTokens;
      steps++;
      await finish({ inputTokens: input, outputTokens: output }, event.response.modelId);
    },
  };
}

const modelId = (model: { modelId: string } | string) => typeof model === "string" ? model : model.modelId;

export const generateText: typeof sdkGenerateText = async options => {
  const usage = await modelUsage(modelId(options.model), "generateText");
  try { return await sdkGenerateText({ ...options,
    stopWhen: [...(Array.isArray(options.stopWhen) ? options.stopWhen : [options.stopWhen ?? stepCountIs(1)]), () => usage.failed],
    onStepFinish: async event => { await usage.step(event); await options.onStepFinish?.(event); },
    // AI SDK 6 invokes onFinish before parsing structured output.
    onFinish: async event => { await usage.finish(event.totalUsage, event.response.modelId); await options.onFinish?.(event); },
  }); } finally { usage.assertRecorded(); }
};

export const generateImage: typeof sdkGenerateImage = async options => {
  const usage = await modelUsage(modelId(options.model), "generujObraz");
  const result = await sdkGenerateImage(options);
  await usage.finish(result.usage, result.responses[0]?.modelId);
  return result;
};

export const embed: typeof sdkEmbed = async options => {
  const usage = await modelUsage(modelId(options.model), "embed");
  const result = await sdkEmbed(options);
  await usage.finish({ inputTokens: result.usage.tokens, outputTokens: 0 });
  return result;
};

export const embedMany: typeof sdkEmbedMany = async options => {
  const usage = await modelUsage(modelId(options.model), "embedMany");
  const result = await sdkEmbedMany(options);
  await usage.finish({ inputTokens: result.usage.tokens, outputTokens: 0 });
  return result;
};
