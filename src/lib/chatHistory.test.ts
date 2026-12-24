import { describe, expect, it } from "vitest";
import { buildHistory, type HistoryMessage } from "./chatHistory";

const user = (content: string): HistoryMessage => ({ role: "user", content });
const ai = (content: string): HistoryMessage => ({ role: "ai", content });
const error = (content: string): HistoryMessage => ({ role: "ai", content, isError: true });

describe("buildHistory", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])("starts with the user and alternates after %i turns", (turns) => {
    const messages = Array.from({ length: turns }, (_, i) => [user(`q${i}`), ai(`a${i}`)]).flat();
    const history = buildHistory(messages);
    expect(history).toHaveLength(Math.min(turns, 5) * 2);
    history.forEach((m, i) => expect(m.role).toBe(i % 2 === 0 ? "user" : "ai"));
    expect(history[history.length - 1].content).toBe(`a${turns - 1}`);
  });

  it("is empty for a new chat", () => expect(buildHistory([])).toEqual([]));

  it("drops errors and the questions they failed to answer", () => {
    const history = buildHistory([user("q0"), error("offline"), user("q1"), ai("a1"), user("q2")]);
    expect(history.map((m) => m.content)).toEqual(["q1", "a1"]);
  });

  it("keeps an answer that was shown but couldn't be saved", () => {
    const history = buildHistory([user("q0"), ai("a0"), error("disk full"), user("q1"), ai("a1")]);
    expect(history.map((m) => m.content)).toEqual(["q0", "a0", "q1", "a1"]);
  });
});
