import { afterEach, describe, expect, it, vi } from "vitest";

const generateContent = vi.fn();
vi.mock("@google/generative-ai", () => ({
  GoogleGenerativeAI: class {
    getGenerativeModel() {
      return { generateContent };
    }
  },
}));
vi.mock("./ai", () => ({ generateEmbedding: vi.fn() }));
vi.mock("./database", () => ({ getAllFiles: vi.fn() }));

import { categorizeBatch } from "./rag";

const files = [
  { fileName: "same.txt", text: "one" },
  { fileName: "same.txt", text: "two" },
  { fileName: "c.txt", text: "three" },
];
const answer = (text: string) => generateContent.mockResolvedValue({ response: { text: () => text } });

afterEach(() => void vi.unstubAllEnvs());

describe("categorizeBatch", () => {
  it("throws when no key is set", async () => {
    vi.stubEnv("VITE_GEMINI_API_KEY", "");
    await expect(categorizeBatch(files, [])).rejects.toThrow("No AI key");
  });

  it("matches answers by id, so same-named files stay separate", async () => {
    vi.stubEnv("VITE_GEMINI_API_KEY", "test");
    answer('```json\n{"0": "Work", "1": "Recipes"}\n```');
    expect(await categorizeBatch(files, [])).toEqual(["Work", "Recipes", undefined]);
  });

  it("throws on an unreadable answer or a failed request", async () => {
    vi.stubEnv("VITE_GEMINI_API_KEY", "test");
    answer("Sorry, I can't.");
    await expect(categorizeBatch(files, [])).rejects.toThrow("couldn't be understood");
    generateContent.mockRejectedValue(new Error("offline"));
    await expect(categorizeBatch(files, [])).rejects.toThrow("offline");
  });
});
