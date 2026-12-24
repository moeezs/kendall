export const MAX_TOOL_ROUNDS = 12;

async function runTool(execute, call) {
  try {
    const result = await execute(call.name, call.args || {});
    return result ?? { error: `${call.name} returned nothing.` };
  } catch (err) {
    console.error(`[telegram] Tool ${call.name} failed:`, err);
    return { error: `${call.name} failed: ${err?.message || err}` };
  }
}

/**
 * Runs the model's tool calls until it answers with text.
 * `start()` and `next(previous, results)` return { text, functionCalls }.
 * `results` holds one { call, response } per call, in the order they were asked for.
 * Always returns text that is safe to send and save.
 */
export async function runToolLoop({ start, next, execute, maxRounds = MAX_TOOL_ROUNDS }) {
  let reply = await start();
  let rounds = 0;
  while (reply.functionCalls?.length) {
    if (rounds === maxRounds)
      return `I stopped after ${maxRounds} rounds of steps, before finishing. Tell me to continue if you want me to keep going.`;
    rounds++;
    const results = [];
    for (const call of reply.functionCalls)
      results.push({ call, response: await runTool(execute, call) });
    reply = await next(reply, results);
  }
  const text = reply.text?.trim();
  if (text) return text;
  return rounds > 0
    ? "I ran the steps, but the model didn't write a summary. Ask me for the status if you want to check."
    : "The model sent back an empty reply. Please try again.";
}
