export const TELEGRAM_LIMIT = 4096;

function cutPoint(text, max) {
  const head = text.slice(0, max + 1);
  for (const separator of ["\n\n", "\n"]) {
    const at = head.lastIndexOf(separator);
    if (at > 0 && at <= max) return at;
  }
  // Don't cut an emoji or other surrogate pair in half.
  const last = text.charCodeAt(max - 1);
  return max > 1 && last >= 0xd800 && last <= 0xdbff ? max - 1 : max;
}

/** Splits on paragraphs, then lines, then hard cuts. No chunk is blank or over max. */
export function splitMessage(text, max = TELEGRAM_LIMIT) {
  const chunks = [];
  let rest = String(text ?? "").replace(/\r\n/g, "\n");
  while (rest.length > max) {
    const at = cutPoint(rest, max);
    chunks.push(rest.slice(0, at));
    rest = rest.slice(at).replace(/^\n+/, "");
  }
  chunks.push(rest);
  return chunks.filter((c) => c.trim());
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Sends text in as many messages as it needs. Never rejects.
 * Returns the last message sent, or null if any part could not be sent.
 */
export async function safeReply(ctx, text, extra) {
  const chunks = splitMessage(text);
  let sent = null;
  for (const [i, chunk] of chunks.entries()) {
    const options = i === chunks.length - 1 ? extra : undefined;
    try {
      try {
        sent = await ctx.reply(chunk, options);
      } catch (err) {
        const seconds = err?.parameters?.retry_after;
        if (!(seconds <= 60)) throw err;
        await wait(seconds * 1000);
        sent = await ctx.reply(chunk, options);
      }
    } catch (err) {
      console.error("[telegram] Could not send a reply:", err?.message || err);
      return null;
    }
  }
  return sent;
}

/** Shows "typing…". Cosmetic, so a failure is ignored. */
export async function showTyping(ctx) {
  try {
    await ctx.sendChatAction("typing");
  } catch {}
}
