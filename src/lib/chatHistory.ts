export interface HistoryMessage {
  role: string;
  content: string;
  /** Set on error bubbles, which are shown to the user but are not part of the conversation. */
  isError?: boolean;
}

const MAX_PAIRS = 5;

/**
 * The most recent complete question/answer pairs. Providers require history to start with
 * the user and to alternate, so unanswered questions and stray answers are dropped.
 */
export function buildHistory(messages: HistoryMessage[], maxPairs = MAX_PAIRS): HistoryMessage[] {
  const real = messages.filter((m) => !m.isError && m.content.trim());
  const pairs: HistoryMessage[][] = [];
  for (let i = 0; i < real.length - 1; i++) {
    if (real[i].role === "user" && real[i + 1].role !== "user") {
      pairs.push([real[i], real[i + 1]]);
      i++;
    }
  }
  return maxPairs > 0 ? pairs.slice(-maxPairs).flat() : [];
}
