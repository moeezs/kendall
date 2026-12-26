import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  settings: new Map<string, string>(),
  disk: new Map<string, number>(),
  files: [] as { id: number; path: string; filename: string }[],
  getSetting: vi.fn(),
  setSetting: vi.fn(),
  keepRunning: vi.fn(),
  getProvider: vi.fn(),
  chat: vi.fn(),
  searchPassages: vi.fn(),
  askFiles: vi.fn(),
  getMessages: vi.fn(),
  saveQuestion: vi.fn(),
  saveAnswer: vi.fn(),
  writeDocument: vi.fn(),
  addDraft: vi.fn(),
  updateDraft: vi.fn(),
  listProjects: vi.fn(),
  listDrafts: vi.fn(),
  reviseDocument: vi.fn(),
  saveDocx: vi.fn(),
  renderPdf: vi.fn(),
}));
vi.mock("../settings", () => ({ getSetting: mocks.getSetting, setSetting: mocks.setSetting }));
vi.mock("../../lib/native", () => ({ keepRunning: mocks.keepRunning }));
vi.mock("../../lib/paths", () => ({ ensureKendallDirs: async () => {}, getDumpPath: async () => "/k/Dump" }));
vi.mock("@tauri-apps/api/path", () => ({ join: async (...parts: string[]) => parts.join("/") }));
vi.mock("@tauri-apps/plugin-fs", () => ({
  mkdir: async () => {},
  exists: async (path: string) => mocks.disk.has(path),
  stat: async (path: string) => ({ size: mocks.disk.get(path) }),
  readFile: async () => new Uint8Array([1]),
  writeFile: async (path: string, data: Uint8Array) => void mocks.disk.set(path, data.length),
}));
vi.mock("../answers", () => ({ askFiles: mocks.askFiles }));
vi.mock("../chats", () => ({
  getMessages: mocks.getMessages,
  saveQuestion: mocks.saveQuestion,
  saveAnswer: mocks.saveAnswer,
}));
vi.mock("../files", () => ({ listFiles: async () => mocks.files, searchPassages: mocks.searchPassages }));
vi.mock("../llm", () => ({ getProvider: mocks.getProvider, chat: mocks.chat, parseJsonObject: JSON.parse }));
vi.mock("../documents", () => ({ writeDocument: mocks.writeDocument, reviseDocument: mocks.reviseDocument }));
vi.mock("../exportDocument", () => ({
  renderDocx: async () => new ArrayBuffer(1),
  saveDocx: mocks.saveDocx,
  renderPdf: mocks.renderPdf,
}));
vi.mock("../projects", () => ({
  createProjectFor: async (name: string) => ({ id: "p", name }),
  getSources: async () => [],
  addDraft: mocks.addDraft,
  updateDraft: mocks.updateDraft,
  listProjects: mocks.listProjects,
  listDrafts: mocks.listDrafts,
}));

import type { TelegramMessage, Update } from "./api";
import { createFakeTelegram, OWNER, TOKEN } from "./fakeTelegram";

const BOT = { name: "Kendall", username: "kendall_bot" };
const SAVED = JSON.stringify({ ...BOT, token: TOKEN, ownerId: OWNER, on: true });

let nextId: number;
let server: ReturnType<typeof createFakeTelegram>["fake"];
let telegram: typeof import("./index");
let filing: typeof import("../filing");

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const status = () => telegram.getTelegram().status;
const savedBot = () => JSON.parse(mocks.settings.get("telegram.bot") || "null");

function message(content: Partial<TelegramMessage>, from = OWNER, type = "private"): Update {
  return { update_id: nextId++, message: { date: 1_800_000_000, from: { id: from }, chat: { type }, ...content } };
}
const text = (content: string, from?: number, type?: string) => message({ text: content }, from, type);
const press = (data: string, from = OWNER, type = "private"): Update => ({
  update_id: nextId++,
  callback_query: { id: "q", from: { id: from }, data, message: { chat: { type } } },
});

/** A promise to settle by hand, for work that is still going when something else happens. */
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

async function startConnected() {
  mocks.settings.set("telegram.bot", SAVED);
  await telegram.startTelegram();
  await pass();
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.settings.clear();
  mocks.disk.clear();
  mocks.files = [{ id: 3, path: "/k/Home/lease.pdf", filename: "lease.pdf" }];
  mocks.getSetting.mockReset().mockImplementation(async (key) => mocks.settings.get(key) ?? "");
  mocks.setSetting.mockReset().mockImplementation(async (key, value) => void mocks.settings.set(key, value));
  mocks.keepRunning.mockReset().mockResolvedValue(undefined);
  mocks.getProvider.mockReset().mockResolvedValue({});
  mocks.chat.mockReset().mockResolvedValue({ text: '{"action":"ask"}' });
  mocks.searchPassages.mockReset().mockResolvedValue([]);
  mocks.askFiles.mockReset().mockResolvedValue({ answer: "No pets.", sources: [] });
  mocks.getMessages.mockReset().mockResolvedValue([]);
  mocks.saveQuestion.mockReset();
  mocks.saveAnswer.mockReset();
  mocks.addDraft.mockReset().mockResolvedValue(1);
  mocks.updateDraft.mockReset();
  mocks.listProjects.mockReset().mockResolvedValue([]);
  mocks.listDrafts.mockReset();
  mocks.reviseDocument.mockReset();
  mocks.saveDocx.mockReset().mockResolvedValue("/k/Projects/Lease/Lease.docx");
  mocks.renderPdf.mockReset().mockReturnValue(new ArrayBuffer(1));
  mocks.writeDocument.mockReset();
  nextId = 100;
  const created = createFakeTelegram();
  server = created.fake;
  vi.stubGlobal("fetch", created.fetch);
  telegram = await import("./index");
  filing = await import("../filing");
});

afterEach(async () => {
  await telegram.turnOff();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("turning on and off", () => {
  it("starts once if it was left on, and stays off if it was turned off", async () => {
    mocks.settings.set("telegram.bot", SAVED);
    await Promise.all([telegram.startTelegram(), telegram.startTelegram()]);
    await pass();
    expect(telegram.getTelegram()).toEqual({ loaded: true, bot: BOT, status: "on" });
    expect(server.openPolls()).toBe(1);
    await telegram.turnOff();
    expect(savedBot().on).toBe(false);

    vi.resetModules();
    telegram = await import("./index");
    await telegram.startTelegram();
    await pass(60_000);
    expect(telegram.getTelegram()).toEqual({ loaded: true, bot: BOT, status: "off" });
    expect(server.openPolls()).toBe(0);
  });

  it("never has two loops, and the last action wins", async () => {
    await startConnected();
    for (let i = 0; i < 20; i++) {
      telegram.turnOff();
      telegram.turnOn();
      telegram.turnOn();
      if (i % 3 === 0) await pass(i);
    }
    await telegram.turnOn();
    await pass(30_000);
    expect([status(), server.openPolls(), server.mostPolls, savedBot().on]).toEqual(["on", 1, 1, true]);

    telegram.turnOff();
    telegram.turnOn();
    await telegram.turnOff();
    await pass(30_000);
    expect([status(), server.openPolls(), server.mostPolls, savedBot().on]).toEqual(["off", 0, 1, false]);
    expect(mocks.keepRunning).toHaveBeenLastCalledWith(false);
  });

  it("forgets everything on disconnect, also between other actions", async () => {
    await startConnected();
    mocks.settings.set("telegram.chat", "c");
    telegram.turnOff();
    const on = telegram.turnOn();
    const gone = telegram.disconnect();
    const late = expect(telegram.turnOn()).rejects.toThrow("Set up Telegram first.");
    await Promise.all([on, gone, late]);
    await pass(30_000);
    expect(telegram.getTelegram()).toEqual({ loaded: true, bot: undefined, status: "off" });
    expect([mocks.settings.get("telegram.bot"), mocks.settings.get("telegram.chat")]).toEqual(["", ""]);
    expect(server.openPolls()).toBe(0);
  });

  it("passes on a failed save and shows what is true", async () => {
    await startConnected();
    mocks.setSetting.mockRejectedValueOnce(new Error("disk is full"));
    await expect(telegram.turnOff()).rejects.toThrow("disk is full");
    expect([status(), server.openPolls()]).toEqual(["off", 0]);
    mocks.setSetting.mockRejectedValueOnce(new Error("disk is full"));
    await expect(telegram.turnOn()).rejects.toThrow("disk is full");
    expect([status(), server.openPolls()]).toEqual(["off", 0]);
  });

  it("sends nothing after off when an answer was being prepared, and doesn't ask again later", async () => {
    await startConnected();
    const answer = pending<{ answer: string; sources: [] }>();
    mocks.askFiles.mockReturnValueOnce(answer.promise);
    server.push(text("Pets?"), text("And cats?"));
    await pass();
    await telegram.turnOff();
    const before = server.calls.length;
    answer.resolve({ answer: "Late", sources: [] });
    await pass(60_000);
    expect(server.calls).toHaveLength(before);

    await telegram.turnOn();
    await pass();
    expect(mocks.askFiles.mock.calls.map(([question]) => question)).toEqual(["Pets?", "And cats?"]);
    expect(server.sent()).toEqual(["No pets."]);
  });

  it("sends nothing after off when the work fails later", async () => {
    await startConnected();
    let fail!: (err: Error) => void;
    mocks.askFiles.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    server.push(text("Pets?"));
    await pass();
    await telegram.turnOff();
    fail(new Error("Groq is busy"));
    await pass(60_000);
    expect(server.sent()).toEqual([]);
  });

  it("answers messages that came while it was off", async () => {
    await startConnected();
    await telegram.turnOff();
    server.push(text("Pets?"));
    await pass(60_000);
    expect(server.sent()).toEqual([]);
    await telegram.turnOn();
    await pass();
    expect(server.sent()).toEqual(["No pets."]);
  });
});

describe("turning off at a bad moment", () => {
  const document = { file_id: "f", file_name: "a.pdf" };

  it("answers later when off comes just before an answer is started", async () => {
    await startConnected();
    const handled = pending<string>();
    mocks.getSetting.mockReturnValueOnce(handled.promise);
    server.push(text("Pets?"));
    await pass();
    await telegram.turnOff();
    handled.resolve("");
    await pass();
    await telegram.turnOn();
    await pass();
    expect(server.sent()).toEqual(["No pets."]);
  });

  it("receives a file later when off comes during its download", async () => {
    await startConnected();
    server.fail = (method) => (method === "getFile" ? "offline" : undefined);
    server.push(message({ document }));
    await pass();
    await telegram.turnOff();
    server.fail = () => undefined;
    await telegram.turnOn();
    await pass();
    expect([...mocks.disk.keys()]).toEqual(["/k/Dump/a.pdf"]);
    expect(server.sent()).toEqual(["Got it. Kendall is filing a.pdf."]);
  });

  it("stops a test that is still trying", async () => {
    await startConnected();
    server.fail = (method) =>
      method === "sendMessage" ? { error_code: 429, parameters: { retry_after: 30 } } : undefined;
    const test = expect(telegram.sendTest()).rejects.toThrow("The test was stopped.");
    await pass();
    await telegram.disconnect();
    await test;
    await pass(60_000);
    expect(server.sent()).toHaveLength(1);
  });
});

describe("failures", () => {
  it("tries again when the connection drops during an answer or a download", async () => {
    await startConnected();
    server.fail = (method) => (["sendMessage", "getFile"].includes(method) ? "offline" : undefined);
    server.push(text("Pets?"));
    await pass(2_000);
    server.fail = (method) => (method === "getFile" ? "offline" : undefined);
    server.push(message({ document: { file_id: "f", file_name: "a.pdf" } }));
    await pass(3_000);
    server.fail = () => undefined;
    await pass(10_000);
    expect(server.sent().slice(-2)).toEqual(["No pets.", "Got it. Kendall is filing a.pdf."]);
    expect(mocks.askFiles).toHaveBeenCalledTimes(1);
  });

  it("says soon that a test can't be sent", async () => {
    await startConnected();
    server.fail = (method) => (method === "sendMessage" ? "offline" : undefined);
    await expect(telegram.sendTest()).rejects.toThrow("can't be reached");
  });

  it("counts settings it can't read as not connected, and can try again when reading fails", async () => {
    mocks.getSetting.mockRejectedValueOnce(new Error("locked"));
    await expect(telegram.startTelegram()).rejects.toThrow("locked");
    mocks.settings.set("telegram.bot", "{oops");
    await telegram.startTelegram();
    expect(telegram.getTelegram()).toEqual({ loaded: true, bot: undefined, status: "off" });
  });

  it("restarts again after a crash long ago", async () => {
    await startConnected();
    for (let day = 0; day < 3; day++) {
      let crashes = 1;
      server.fail = (method) => (method === "getUpdates" && crashes-- > 0 ? { error_code: 400 } : undefined);
      await pass(24 * 60 * 60_000);
    }
    expect(status()).toBe("on");
  });

  it("goes offline and comes back by itself", async () => {
    await startConnected();
    server.fail = () => "offline";
    await pass(120_000);
    expect(status()).toBe("offline");
    server.fail = () => undefined;
    await pass(30_000);
    expect(status()).toBe("on");
    expect(mocks.keepRunning).toHaveBeenCalledTimes(1);
  });

  it("rides out two conflicts, but not a lasting one", async () => {
    let conflicts = 2;
    server.fail = (method) => (method === "getUpdates" && conflicts-- > 0 ? { error_code: 409 } : undefined);
    await startConnected();
    await pass(6_000);
    expect(status()).toBe("on");

    conflicts = Infinity;
    await pass(60_000);
    expect(status()).toBe("conflict");
    conflicts = 0;
    await telegram.turnOn();
    await pass();
    expect(status()).toBe("on");
  });

  it("stops when the token is refused", async () => {
    server.fail = () => ({ error_code: 401 });
    await startConnected();
    expect(status()).toBe("rejected");
    expect(mocks.keepRunning).toHaveBeenLastCalledWith(true);
  });

  it("restarts once after a crash, then stops", async () => {
    server.fail = (method) => (method === "getUpdates" ? { error_code: 400 } : undefined);
    await startConnected();
    expect(status()).toBe("stopped");
    expect(server.calls.filter((call) => call.method === "getUpdates")).toHaveLength(2);
    server.fail = () => undefined;
    await telegram.turnOn();
    await pass();
    expect(status()).toBe("on");
  });

  it("tells the owner about a failed message once and carries on", async () => {
    await startConnected();
    mocks.askFiles.mockRejectedValueOnce(new Error("Groq is busy."));
    server.push(text("One?"), text("Two?"));
    await pass(60_000);
    expect(server.sent()).toEqual(["That didn't work. Groq is busy.", "No pets."]);
  });

  it("carries on when even the apology can't be sent", async () => {
    await startConnected();
    server.fail = (method) => (method === "sendMessage" ? { error_code: 403 } : undefined);
    server.push(text("One?"));
    await pass();
    server.fail = () => undefined;
    server.push(text("Two?"));
    await pass();
    expect(server.sent().slice(-1)).toEqual(["No pets."]);
    expect(mocks.askFiles).toHaveBeenCalledTimes(2);
  });

  it("waits as long as Telegram asks", async () => {
    await startConnected();
    let limited = true;
    server.fail = (method) =>
      method === "sendMessage" && limited ? { error_code: 429, parameters: { retry_after: 5 } } : undefined;
    server.push(text("Pets?"));
    await pass(4_900);
    expect(server.sent()).toHaveLength(1);
    limited = false;
    await pass(200);
    expect(server.sent()).toEqual(["No pets.", "No pets."]);
  });

  it("never puts the token in an error", async () => {
    server.fail = () => "offline";
    const error = await telegram.checkToken(TOKEN).catch((err) => err);
    expect(error.message).toMatch(/can't be reached/);
    await startConnected();
    await expect(telegram.sendTest()).rejects.not.toThrow(TOKEN);
    const logged = vi
      .mocked(console.error)
      .mock.calls.flat()
      .map((value) => String((value as Error)?.stack ?? value));
    expect([error.stack, ...logged].join()).not.toContain(TOKEN);
  });
});

describe("who it answers", () => {
  it("ignores strangers, groups and their buttons", async () => {
    await startConnected();
    const before = server.calls.filter((call) => call.method !== "getUpdates").length;
    server.push(text("hi", 8), text("/start", 8), text("hi", OWNER, "group"));
    server.push(press("3", 8), press("3", OWNER, "group"));
    await pass(1_000);
    expect(server.calls.filter((call) => call.method !== "getUpdates")).toHaveLength(before);
    server.push(text("hi"));
    await pass();
    expect(server.sent()).toHaveLength(1);
  });
});

describe("pairing", () => {
  const pairWith = (code: string, signal = new AbortController().signal) => telegram.pair(TOKEN, BOT, code, signal);

  it("only accepts the exact code from a private chat, then answers that phone", async () => {
    const paired = pairWith("abc");
    server.push(text("/start abd", 8), text("/start", 8), text("/start abc", 8, "group"), text("/start abc"));
    await paired;
    await pass();
    expect(savedBot()).toEqual({ ...BOT, token: TOKEN, ownerId: OWNER, on: true });
    expect(status()).toBe("on");
    expect(server.sent()).toEqual([expect.stringContaining("You're connected.")]);
    server.push(text("/start abc", 8), text("Pets?"));
    await pass();
    expect(server.sent().slice(1)).toEqual(["No pets."]);
  });

  it("stays connected when the welcome can't be sent or its signal aborts later", async () => {
    const screen = new AbortController();
    server.fail = (method) => (method === "sendMessage" ? { error_code: 403 } : undefined);
    const paired = pairWith("abc", screen.signal);
    server.push(text("/start abc"));
    await paired;
    screen.abort();
    await pass(60_000);
    expect(telegram.getTelegram()).toMatchObject({ bot: BOT, status: "on" });
    expect(savedBot().on).toBe(true);
  });

  it("undoes the connection when the screen is left while it is being saved", async () => {
    const saving = pending<void>();
    const screen = new AbortController();
    const paired = expect(pairWith("abc", screen.signal)).rejects.toMatchObject({ name: "AbortError" });
    await pass();
    mocks.setSetting.mockImplementation(async (key, value) => {
      if (key === "telegram.bot") await saving.promise;
      mocks.settings.set(key, value);
    });
    server.push(text("/start abc"));
    await pass();
    screen.abort();
    saving.resolve();
    await paired;
    await pass(30_000);
    expect([telegram.getTelegram().bot, savedBot(), server.openPolls()]).toEqual([undefined, null, 0]);
  });

  it("expires after ten minutes", async () => {
    const paired = expect(pairWith("abc")).rejects.toBeInstanceOf(telegram.PairingExpired);
    await pass(10 * 60_000);
    await paired;
    server.push(text("/start abc"));
    await pass(60_000);
    expect([telegram.getTelegram().bot, server.openPolls()]).toEqual([undefined, 0]);
  });

  it("stops when aborted, and a new code replaces the old one", async () => {
    const screen = new AbortController();
    const first = expect(pairWith("abc", screen.signal)).rejects.toMatchObject({ name: "AbortError" });
    await pass(1_000);
    screen.abort();
    const second = expect(pairWith("def")).rejects.toMatchObject({ name: "AbortError" });
    await pass(1_000);
    const third = pairWith("ghi");
    server.push(text("/start abc"), text("/start def"), text("/start ghi"));
    await Promise.all([first, second, third]);
    await pass();
    expect([server.mostPolls, server.openPolls(), status()]).toEqual([1, 1, "on"]);
  });

  it("makes a new code each time, and checks tokens", async () => {
    expect(telegram.newPairingCode()).toMatch(/^[0-9a-f]{32}$/);
    expect(telegram.newPairingCode()).not.toBe(telegram.newPairingCode());
    expect(await telegram.checkToken(` ${TOKEN}\n`)).toEqual(BOT);
    await expect(telegram.checkToken("hello")).rejects.toThrow("doesn't look like a bot token");
    server.fail = () => ({ error_code: 401 });
    await expect(telegram.checkToken(TOKEN)).rejects.toThrow("didn't accept this token");
  });
});

describe("what it does", () => {
  it("answers in the saved chat with sources and a button for each file", async () => {
    await startConnected();
    const source = { path: "/k/Home/lease.pdf", filename: "lease.pdf", page: 2, quote: "" };
    mocks.settings.set("telegram.chat", "c");
    mocks.getMessages.mockResolvedValue([
      { role: "user", content: "failed", sources: [] },
      { role: "user", content: "a", sources: [] },
      { role: "ai", content: "b", sources: [] },
    ]);
    const sources = [source, { ...source, quote: "x" }, { ...source, page: 3 }];
    mocks.askFiles.mockResolvedValue({ answer: "No.", sources });
    server.push(text("Pets?"));
    await pass();
    expect(mocks.askFiles.mock.calls[0][1].map((turn: { content: string }) => turn.content)).toEqual(["a", "b"]);
    expect(mocks.saveQuestion).toHaveBeenCalledWith("c", "Pets?");
    const { params } = server.calls.find((call) => call.method === "sendMessage")!;
    expect(params.text).toBe("No.\n\nFrom: lease.pdf, page 2\nFrom: lease.pdf, page 3");
    expect(JSON.parse(params.reply_markup).inline_keyboard).toEqual([[{ text: "Send lease.pdf", callback_data: "3" }]]);
  });

  it("sends a file from its button, or says why it can't", async () => {
    await startConnected();
    server.push(press("3"), press("99"));
    await pass();
    mocks.disk.set("/k/Home/lease.pdf", 10);
    server.push(press("3"));
    await pass();
    mocks.disk.set("/k/Home/lease.pdf", 51 * 1024 * 1024);
    server.push(press("3"));
    await pass();
    expect(server.files()).toEqual(["lease.pdf"]);
    expect(server.sent()).toEqual([
      "That file isn't there any more.",
      "That file isn't there any more.",
      expect.stringContaining("over 50 MB"),
    ]);
    expect(server.calls.filter((call) => call.method === "answerCallbackQuery")).toHaveLength(4);
  });

  it("puts files in Dump without replacing any, and passes on what became of them", async () => {
    await startConnected();
    mocks.disk.set("/k/Dump/bill.pdf", 5);
    const document = { file_id: "f", file_name: "../bill.pdf" };
    server.push(message({ document: { ...document, file_name: "bill.pdf" } }), message({ document }));
    await pass();
    expect([...mocks.disk.keys()]).toEqual(["/k/Dump/bill.pdf", "/k/Dump/bill (2).pdf", "/k/Dump/bill (3).pdf"]);

    filing.tellFiled("/k/Dump/other.pdf", "/k/Finance/other.pdf", "Finance");
    filing.tellFiled("/k/Dump/bill (2).pdf", "/k/Finance/bill (2).pdf", "Finance");
    filing.tellFiled("/k/Dump/bill (2).pdf", "/k/Finance/bill (2).pdf", "Finance");
    await pass();
    expect(server.sent()[0]).toBe("Got it. Kendall is filing bill (2).pdf.");
    expect(server.sent().slice(2)).toEqual(["Filed bill (2).pdf in Finance."]);
  });

  it("names photos by date, refuses big files, and says when filing waits or needs help", async () => {
    await startConnected();
    mocks.getProvider.mockResolvedValue(undefined);
    server.push(message({ photo: [{ file_id: "s" }, { file_id: "l" }] }));
    await pass();
    const [path] = mocks.disk.keys();
    expect(path).toMatch(/^\/k\/Dump\/photo \d{4}-\d\d-\d\d at \d\d\.\d\d\.jpg$/);
    expect(server.calls.find((call) => call.method === "getFile")!.params.file_id).toBe("l");
    expect(server.sent()[0]).toContain("waits in Dump");

    const row = { path, name: "photo.jpg", detail: "Kendall isn't sure" };
    filing.tellView({ needsChoice: [row], failed: [row], inProgress: [], waiting: [], unindexed: [] });
    server.push(message({ document: { file_id: "f", file_size: 21 * 1024 * 1024 } }), message({}));
    await pass();
    expect(server.sent().slice(1)).toEqual([
      "photo.jpg needs a folder. Pick one in Kendall's Inbox.",
      expect.stringContaining("over 20 MB"),
      "Kendall can take questions, files and photos.",
    ]);
  });

  it("says something when the AI's answer is empty", async () => {
    await startConnected();
    mocks.askFiles.mockResolvedValue({ answer: "", sources: [] });
    server.push(text("Pets?"));
    await pass();
    expect(server.sent()).toEqual([expect.stringContaining("no answer")]);
  });

  it("sends no news about another file that got the same name", async () => {
    await startConnected();
    server.push(message({ document: { file_id: "f", file_name: "a.pdf" } }));
    await pass();
    filing.forgetMissing(["/k/Dump/a.pdf"]);
    filing.forgetMissing([]);
    filing.tellFiled("/k/Dump/a.pdf", "/k/Work/a.pdf", "Work");
    await pass();
    expect(server.sent()).toHaveLength(1);
  });

  it("doesn't send filing news after off", async () => {
    await startConnected();
    server.push(message({ document: { file_id: "f", file_name: "a.pdf" } }));
    await pass();
    await telegram.turnOff();
    filing.tellFiled("/k/Dump/a.pdf", "/k/Work/a.pdf", "Work");
    await pass();
    expect(server.sent()).toHaveLength(1);
  });

  it("starts a new chat, explains itself, and says when there is no AI", async () => {
    await startConnected();
    server.push(text("One?"), text("/new"), text("Two?"), text("/start"), text("/write"));
    await pass();
    const [[first], [second]] = mocks.saveQuestion.mock.calls;
    expect(first).not.toBe(second);
    expect(server.sent()[3]).toContain("Ask me anything");
    expect(server.sent()[4]).toContain("Say what to write");
    mocks.getProvider.mockResolvedValue(undefined);
    server.push(text("Pets?"), text("/write a report"));
    await pass();
    expect(server.sent().slice(5)).toEqual(Array(2).fill(expect.stringContaining("no AI set up")));
  });

  it("sends a test while off", async () => {
    await startConnected();
    await telegram.turnOff();
    await telegram.sendTest();
    expect(server.sent()).toHaveLength(1);
    expect(status()).toBe("off");
  });
});

describe("requests in plain words", () => {
  const means = (intent: object) => mocks.chat.mockResolvedValue({ text: JSON.stringify(intent) });
  const askedFor = async (message: string) => {
    server.push(text(message));
    await pass();
  };

  it("sends the one file that fits, or asks which", async () => {
    mocks.disk.set("/k/Home/lease.pdf", 10);
    await startConnected();
    means({ action: "send", details: "my rental contract" });
    await askedFor("send me my lease");
    expect(server.sent()).toEqual([expect.stringContaining("couldn't find that file")]);

    mocks.searchPassages.mockResolvedValue([{ path: "/k/Home/lease.pdf" }, { path: "/k/Home/lease.pdf" }]);
    await askedFor("send me my lease");
    expect(server.files()).toEqual(["lease.pdf"]);

    mocks.files.push({ id: 4, path: "/k/Home/old lease.docx", filename: "old lease.docx" });
    mocks.searchPassages.mockResolvedValue(mocks.files);
    await askedFor("send me my lease");
    expect(server.sent()[1]).toBe("Which one should I send?");
    expect(mocks.saveAnswer.mock.lastCall![1]).toBe("Which one should I send?\n- lease.pdf\n- old lease.docx");
    expect(server.calls.filter((call) => call.params.reply_markup)[0].params.reply_markup).toContain("old lease.docx");

    for (const details of ["Lease.pdf", "the lease"]) {
      means({ action: "send", details });
      await askedFor("the first one");
    }
    expect(server.files()).toEqual(["lease.pdf", "lease.pdf", "lease.pdf"]);
  });

  it("chats without searching, and takes an unusable answer as a question", async () => {
    await startConnected();
    means({ action: "talk", reply: "Hi! What do you need?" });
    await askedFor("Hey?");
    expect(server.sent()).toEqual(["Hi! What do you need?"]);
    expect(mocks.askFiles).not.toHaveBeenCalled();

    for (const answer of ["Sure!", "{}", '{"action":"talk"}']) {
      mocks.chat.mockResolvedValue({ text: answer });
      await askedFor("Pets?");
    }
    expect(mocks.askFiles).toHaveBeenCalledTimes(3);
  });

  it("writes what earlier messages asked for", async () => {
    await startConnected();
    mocks.getMessages.mockResolvedValue([
      { role: "user", content: "Write an essay about bees", sources: [] },
      { role: "ai", content: "I can't.", sources: [{ filename: "bees.pdf" }] },
    ]);
    means({ action: "write", details: "An essay about bees" });
    mocks.writeDocument.mockImplementation(async function* () {
      yield { title: "Bees", sections: [{ heading: "Hives", text: "Busy." }] };
    });
    await askedFor("Create a pdf and send it to me");
    expect(mocks.chat.mock.calls[0][1].messages[1].content).toContain("Write an essay about bees");
    expect(mocks.chat.mock.calls[0][1].messages[1].content).toContain("You: I can't.\n(from the file bees.pdf)");
    expect(mocks.writeDocument.mock.calls[0][0]).toBe("An essay about bees");
    expect(server.files()).toEqual(["Bees.docx", "Bees.pdf"]);
    expect(mocks.saveAnswer.mock.calls[0][1]).toContain("“Bees” is ready.");
  });

  describe("about a document it wrote", () => {
    const bees = { title: "Bees: A Life", sections: [{ heading: "Hives", text: "Busy." }] };
    beforeEach(async () => {
      await startConnected();
      mocks.listProjects.mockResolvedValue([
        { id: "old", name: "Bees A Life", edited: new Date() },
        { id: "new", name: "Bees A Life (2)", edited: new Date() },
        { id: "empty", name: "Taxes" },
      ]);
      mocks.listDrafts.mockResolvedValue([{ ...bees, id: 1, savedAt: new Date() }]);
    });

    it("sends it again, not a file that is a bit like it", async () => {
      mocks.searchPassages.mockResolvedValue([{ path: "/k/Home/lease.pdf" }]);
      means({ action: "send", details: "The essay “Bees: A Life (2)”" });
      await askedFor("send me that again");
      expect(mocks.chat.mock.calls[0][1].messages[1].content).toContain("- Bees A Life\n- Bees A Life (2)\n\n");
      expect(mocks.listDrafts).toHaveBeenCalledWith("new");
      expect(server.files()).toEqual(["Bees A Life.docx", "Bees A Life.pdf"]);
      expect(mocks.saveDocx).not.toHaveBeenCalled();
    });

    it("lists what it wrote when no file fits", async () => {
      means({ action: "send", details: "my homework" });
      await askedFor("send me my homework");
      expect(server.sent()[0]).toMatch(/couldn't find that file[\s\S]*- Bees A Life\n- Bees A Life \(2\)$/);
    });

    it("changes it as a new version", async () => {
      const short = { title: "Bees", sections: [{ heading: "Hives", text: "Bzz." }] };
      mocks.reviseDocument.mockResolvedValue(short);
      means({ action: "change", document: "Bees A Life", details: "Make it shorter" });
      await askedFor("make it shorter");
      expect(mocks.reviseDocument.mock.calls[0].slice(0, 2)).toEqual([expect.objectContaining(bees), "Make it shorter"]);
      expect(mocks.addDraft).toHaveBeenCalledWith("old", short);
      expect(server.files()).toEqual(["Bees.docx", "Bees.pdf"]);
      expect(server.sent()[1]).toContain("“Bees A Life” is ready.");
    });

    it("sends nothing when changing fails, or the document is unknown or unfinished", async () => {
      mocks.reviseDocument.mockRejectedValue(new Error("Too long."));
      means({ action: "change", document: "Bees A Life", details: "Make it shorter" });
      await askedFor("make it shorter");
      expect(server.sent()[1]).toContain("Your draft wasn't changed. Too long.");

      means({ action: "change", details: "Make it shorter" });
      await askedFor("make it shorter");
      expect(server.sent()[2]).toContain("Which document");

      mocks.listDrafts.mockResolvedValue([{ ...bees, sections: [{ heading: "Hives", text: "" }] }]);
      means({ action: "send", details: "Bees A Life" });
      await askedFor("send it");
      expect(server.sent()[3]).toContain("isn't finished");
      expect(server.files()).toEqual([]);
    });
  });
});

describe("/write", () => {
  const plan = { title: "Lease", sections: [{ heading: "Pets", text: "" }] };
  const done = { title: "Lease", sections: [{ heading: "Pets", text: "None." }] };
  /** The first call plans, the second writes. */
  function writes(section: Promise<unknown>) {
    mocks.writeDocument.mockImplementation(async function* (from: unknown) {
      if (typeof from === "string") yield plan;
      else {
        await section;
        yield done;
      }
    });
  }

  it("saves the draft in a project and sends Word and PDF", async () => {
    await startConnected();
    writes(Promise.resolve());
    server.push(text("/write my lease"));
    await pass();
    expect(mocks.addDraft).toHaveBeenCalledWith("p", plan);
    expect(mocks.updateDraft).toHaveBeenCalledWith(1, done);
    expect(server.files()).toEqual(["Lease.docx", "Lease.pdf"]);

    mocks.renderPdf.mockImplementation(() => {
      throw new Error("Not Latin");
    });
    server.push(text("/write my lease"));
    await pass();
    expect(server.files().slice(2)).toEqual(["Lease.docx"]);
    expect(server.sent().slice(-1)[0]).toContain("only a Word file");
  });

  it("says where the unfinished draft is when writing fails", async () => {
    await startConnected();
    const failed = Promise.reject(new Error("Groq is busy."));
    failed.catch(() => {});
    writes(failed);
    server.push(text("/write my lease"));
    await pass();
    expect(server.sent()[1]).toMatch(/Groq is busy\.[\s\S]*under “Lease”/);
    expect(server.files()).toEqual([]);
  });

  it("turns off at once while writing, and sends nothing", async () => {
    await startConnected();
    const section = pending<void>();
    writes(section.promise);
    server.push(text("/write my lease"));
    await pass(10_000);
    expect(server.calls.filter((call) => call.method === "sendChatAction").length).toBeGreaterThan(2);
    await telegram.turnOff();
    const before = server.calls.length;
    section.resolve();
    await pass(60_000);
    expect(server.calls).toHaveLength(before);
  });
});
