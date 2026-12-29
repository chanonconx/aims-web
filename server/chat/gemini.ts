import { createPartFromFunctionResponse, GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';
import { z } from 'zod';
import type { Turn } from './context.ts';
import { buildTools, MAX_TOOL_ROUNDS, SYSTEM, userPrompt, type HistoryMessage } from './tools.ts';

/** Tried in order: when one is overloaded, out of quota or gives no usable answer, the next one answers. */
const MODELS = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash').split(',').map((m) => m.trim());

/** Throws when no model gives a usable answer; the caller then answers in basic mode. */
export async function answerWithGemini(turn: Turn, history: HistoryMessage[]): Promise<string> {
  let failure: unknown;
  for (const model of MODELS) {
    try {
      return await answerWithModel(model, turn, history);
    } catch (e) {
      console.error(`${model} failed:`, e instanceof Error ? e.message : e);
      failure = e;
      turn.sources.clear();
      turn.preview = null;
    }
  }
  throw failure;
}

async function answerWithModel(model: string, turn: Turn, history: HistoryMessage[]): Promise<string> {
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { baseUrl: process.env.GEMINI_BASE_URL, timeout: 20_000, retryOptions: { attempts: 1 } },
  });
  const tools = buildTools(turn);
  const functionDeclarations = tools.map(({ name, description, inputSchema }) => {
    const { $schema: _, ...parametersJsonSchema } = z.toJSONSchema(inputSchema);
    return { name, description, parametersJsonSchema };
  });
  const contents: Content[] = [
    ...history.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.content }] })),
    { role: 'user', parts: [{ text: await userPrompt(turn) }] },
  ];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: SYSTEM,
        tools: [{ functionDeclarations }],
        maxOutputTokens: 16_000,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    });
    const candidate = response.candidates?.[0];
    if (candidate?.finishReason !== 'STOP' || !candidate.content) {
      throw new Error(`Unusable answer (finish reason: ${candidate?.finishReason ?? response.promptFeedback?.blockReason})`);
    }
    const calls = response.functionCalls ?? [];
    if (!calls.length) {
      const text = response.text?.trim();
      if (!text) throw new Error('Empty answer');
      return text;
    }
    contents.push(candidate.content); // unchanged: it carries the thought signatures the next request needs
    const parts = [];
    for (const call of calls) {
      parts.push(createPartFromFunctionResponse(call.id ?? '', call.name ?? '', await runTool(tools, call.name, call.args)));
    }
    contents.push({ role: 'user', parts });
  }
  throw new Error(`No answer after ${MAX_TOOL_ROUNDS} tool rounds`);
}

async function runTool(tools: ReturnType<typeof buildTools>, name?: string, args: unknown = {}) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { error: `Unknown tool: ${name}` };
  const input = tool.inputSchema.safeParse(args);
  return input.success ? { output: await tool.run(input.data) } : { error: z.prettifyError(input.error) };
}
