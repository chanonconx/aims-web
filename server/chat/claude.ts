import Anthropic from '@anthropic-ai/sdk';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { Turn } from './context.ts';
import { buildTools, MAX_TOOL_ROUNDS, SYSTEM, userPrompt, type HistoryMessage } from './tools.ts';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5-6';

/** Throws when no usable answer comes back; the caller then answers in basic mode. */
export async function answerWithClaude(turn: Turn, history: HistoryMessage[]): Promise<string> {
  const final = await new Anthropic().beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 16000,
    max_iterations: MAX_TOOL_ROUNDS,
    output_config: { effort: 'medium' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thread: false, // on a message thread the API may skip the fallback models
    cache_control: { type: 'ephemeral' },
    system: SYSTEM,
    tools: buildTools(turn).map((tool) => betaZodTool(tool)),
    messages: [...history, { role: 'user', content: await userPrompt(turn) }],
  });
  const text = final.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
  if (final.stop_reason !== 'end_turn' || !text) throw new Error(`Unusable answer (stop_reason: ${final.stop_reason})`);
  return text;
}
