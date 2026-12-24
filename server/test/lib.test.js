import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import { join } from "node:path";
import BetterSqlite3 from "better-sqlite3";
import PDFDocument from "pdfkit";
import { createConfirmations } from "../lib/confirmations.js";
import { createHealthServer } from "../lib/health.js";
import { loadHistory } from "../lib/history.js";
import { safeReply, splitMessage } from "../lib/messages.js";
import { nameProblem } from "../lib/names.js";
import { extractPdfText } from "../lib/pdf.js";
import {
  deleteProject,
  ensureProjectFolder,
  locateProject,
  pickFormat,
  safeFilename,
  withExtension,
  writeFileIn,
  writeNewFileIn,
} from "../lib/safe-fs.js";
import { runToolLoop } from "../lib/tools.js";

function tempHome(t) {
  const root = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), "kendall-test-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectsDir = join(root, "Projects");
  const trashDir = join(root, "Trash");
  const outside = join(root, "Documents");
  for (const dir of [projectsDir, trashDir, outside]) fs.mkdirSync(dir);
  fs.writeFileSync(join(outside, "keep.txt"), "keep");
  return { root, projectsDir, trashDir, outside };
}

const HOSTILE = [
  "../../../Documents", "../Documents", "..", ".", "", "   ", "/etc", "a/b",
  "a\\b", "C:x", ".hidden", " ..", "a\u0000b", "a\nb", "x".repeat(101),
  undefined, null, 5,
];

test("hostile project names are rejected and never touch the disk", (t) => {
  const { projectsDir, trashDir, outside } = tempHome(t);
  for (const name of HOSTILE) {
    assert.ok(nameProblem(name), `${JSON.stringify(name)} should be rejected`);
    assert.throws(() => ensureProjectFolder(projectsDir, name));
    let removed = 0;
    const outcome = deleteProject({ projectsDir, trashDir, name, removeRows: () => removed++ });
    assert.equal(outcome.folder, "unsafe");
    assert.equal(removed, 1, "the row can still be removed");
  }
  assert.deepEqual(fs.readdirSync(projectsDir), []);
  assert.deepEqual(fs.readdirSync(trashDir), []);
  assert.ok(fs.existsSync(join(outside, "keep.txt")));
});

test("ordinary names are accepted", (t) => {
  const { projectsDir } = tempHome(t);
  for (const name of ["Marketing", "Q4 (final)", "Café ☕", "a..b", "x".repeat(100)]) {
    assert.equal(nameProblem(name), null);
    assert.equal(ensureProjectFolder(projectsDir, name), join(projectsDir, name));
  }
});

test("symlinked projects and files are not followed", (t) => {
  const { projectsDir, trashDir, outside } = tempHome(t);
  fs.symlinkSync(outside, join(projectsDir, "Link"));
  assert.equal(locateProject(projectsDir, "Link").kind, "unsafe");
  assert.throws(() => ensureProjectFolder(projectsDir, "Link"), /symlink/);
  deleteProject({ projectsDir, trashDir, name: "Link", removeRows() {} });
  assert.ok(fs.existsSync(join(outside, "keep.txt")));

  const dir = ensureProjectFolder(projectsDir, "Real");
  fs.symlinkSync(join(outside, "keep.txt"), join(dir, "out.txt"));
  assert.throws(() => writeFileIn(dir, "out.txt", "changed"), /symlink/);
  assert.equal(writeNewFileIn(dir, "out.txt", "new"), join(dir, "out (2).txt"));
  assert.equal(fs.readFileSync(join(outside, "keep.txt"), "utf8"), "keep");
});

test("deleting moves the folder to the Trash without replacing anything there", (t) => {
  const { projectsDir, trashDir } = tempHome(t);
  fs.mkdirSync(join(trashDir, "P"));
  for (const text of ["one", "two"]) {
    fs.writeFileSync(join(ensureProjectFolder(projectsDir, "P"), "f.txt"), text);
    const { folder, trashedTo } = deleteProject({ projectsDir, trashDir, name: "P", removeRows() {} });
    assert.equal(folder, "trashed");
    assert.equal(fs.readFileSync(join(trashedTo, "f.txt"), "utf8"), text);
    assert.equal(locateProject(projectsDir, "P").kind, "missing");
  }
  assert.equal(fs.readdirSync(trashDir).length, 3);
});

test("a failed delete keeps both the folder and the row", (t) => {
  const { root, projectsDir, trashDir } = tempHome(t);
  const dir = ensureProjectFolder(projectsDir, "P");
  const notAFolder = join(root, "blocked");
  fs.writeFileSync(notAFolder, "");
  let removed = false;
  assert.throws(() =>
    deleteProject({ projectsDir, trashDir: notAFolder, name: "P", removeRows: () => (removed = true) }),
  );
  assert.equal(removed, false);
  assert.ok(fs.existsSync(dir));

  assert.throws(
    () => deleteProject({ projectsDir, trashDir, name: "P", removeRows() { throw new Error("db locked"); } }),
    /db locked/,
  );
  assert.ok(fs.existsSync(dir), "the folder is put back");
  assert.deepEqual(fs.readdirSync(trashDir), []);
});

test("file names stay in their folder and uploads don't overwrite each other", (t) => {
  const { outside } = tempHome(t);
  for (const name of ["../../x.txt", "/etc/passwd", "..", "", "a\u0000b", "y".repeat(400) + ".txt"]) {
    const path = writeFileIn(outside, name, "x");
    assert.equal(join(path, ".."), outside);
  }
  const names = [1, 2, 3].map((n) => writeNewFileIn(outside, "r.pdf", String(n)));
  assert.deepEqual(names, ["r.pdf", "r (2).pdf", "r (3).pdf"].map((n) => join(outside, n)));
  assert.equal(fs.readFileSync(names[0], "utf8"), "1");
  assert.equal(
    writeNewFileIn(outside, "db.txt", "x", (n) => n === "db.txt"),
    join(outside, "db (2).txt"),
  );
  assert.equal(safeFilename(".."), "file");
});

test("exports get the right extension", () => {
  for (const name of ["essay", "essay.txt", "essay.docx", "essay.pdf", "essay.PDF", "essay.pdf.txt"])
    assert.equal(withExtension(name, "pdf"), "essay.pdf");
  assert.equal(withExtension("Report v1.2", "docx"), "Report v1.2.docx");
  assert.equal(withExtension("", "txt"), "document.txt");
  assert.equal(pickFormat(undefined, "a.docx"), "docx");
  assert.equal(pickFormat("PDF", "a.txt"), "pdf");
  assert.equal(pickFormat("odd", "a.pdf"), "txt");
});

test("splitMessage keeps every character and stays within the limit", () => {
  const texts = [
    "x".repeat(10000),
    "One. ".repeat(3000),
    Array.from({ length: 60 }, (_, i) => `Para ${i} ${"word ".repeat(40)}`).join("\n\n"),
    Array.from({ length: 900 }, (_, i) => `line ${i}`).join("\n"),
    "😀".repeat(5000),
    "y".repeat(4097),
    `Short\n\n${"z".repeat(9000)}`,
  ];
  for (const text of texts) {
    const chunks = splitMessage(text);
    assert.ok(chunks.length > 1);
    for (const c of chunks) {
      assert.ok(c.length <= 4096 && c.trim());
      assert.ok(c.isWellFormed(), "no emoji is cut in half");
    }
    assert.equal(chunks.join("").replace(/\n/g, ""), text.replace(/\n/g, ""));
  }
  assert.deepEqual(splitMessage("a\n\nb\nc"), ["a\n\nb\nc"]);
  assert.deepEqual(splitMessage("aaa\n\nbbb\nccc", 8), ["aaa", "bbb\nccc"]);
  assert.deepEqual(splitMessage("aaaa\nbbbb", 5), ["aaaa", "bbbb"]);
  assert.deepEqual(splitMessage("x".repeat(4096)).length, 1);
  assert.deepEqual(splitMessage("  \n "), []);
});

test("safeReply never rejects, and puts buttons on the last part", async (t) => {
  t.mock.method(console, "error", () => {});
  const sent = [];
  const ctx = { reply: async (text, extra) => (sent.push({ text, extra }), { message_id: sent.length }) };
  const last = await safeReply(ctx, "x".repeat(5000), { reply_markup: 1 });
  assert.equal(last.message_id, 2);
  assert.deepEqual(sent.map((s) => s.extra), [undefined, { reply_markup: 1 }]);
  const broken = { reply: async () => { throw new Error("blocked by user"); } };
  assert.equal(await safeReply(broken, "hi"), null);
});

test("history windows of 1 to 60 messages start with the user and leave out the current one", () => {
  const db = new BetterSqlite3(":memory:");
  db.exec("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT, role TEXT, content TEXT)");
  const add = (chat, role, content) =>
    db.prepare("INSERT INTO messages (chat_id, role, content) VALUES (?, ?, ?)").run(chat, role, content).lastInsertRowid;
  for (let count = 1; count <= 60; count++) {
    const chat = `c${count}`;
    let id;
    for (let i = 1; i <= count; i++) {
      // Make the newest message, the current one, a user turn
      const role = (count - i) % 2 === 0 ? "user" : "ai";
      id = add(chat, role, `m${i}`);
    }
    const turns = loadHistory(db, chat, id);
    assert.ok(turns.length <= 40);
    if (count > 2) assert.ok(turns.length > 0);
    turns.forEach((turn, i) => assert.equal(turn.role, i % 2 ? "model" : "user"));
    const texts = turns.map((turn) => turn.parts[0].text);
    assert.ok(!texts.includes(`m${count}`), "the current message is not repeated");
    if (count > 2) assert.equal(texts.at(-1), `m${count - 1}`);
  }
  add("odd", "ai", "stray reply");
  add("odd", "user", "a");
  add("odd", "ai", "");
  add("odd", "user", "b");
  assert.deepEqual(loadHistory(db, "odd", 1e9), [{ role: "user", parts: [{ text: "a\n\nb" }] }]);
});

test("parallel tool calls all run in order, and errors go back to the model", async (t) => {
  t.mock.method(console, "error", () => {});
  const ran = [];
  let received;
  const text = await runToolLoop({
    start: async () => ({ text: "", functionCalls: [{ name: "a", args: { n: 1 } }, { name: "bad" }, { name: "a", args: { n: 2 } }] }),
    next: async (_, results) => ((received = results), { text: "done", functionCalls: [] }),
    execute: async (name, args) => {
      ran.push([name, args]);
      if (name === "bad") throw new Error("boom");
      return { result: args.n };
    },
  });
  assert.equal(text, "done");
  assert.deepEqual(ran, [["a", { n: 1 }], ["bad", {}], ["a", { n: 2 }]]);
  assert.deepEqual(received.map((r) => r.response), [{ result: 1 }, { error: "bad failed: boom" }, { result: 2 }]);
});

test("the tool loop stops at its limit and never returns empty text", async () => {
  const again = async () => ({ text: "", functionCalls: [{ name: "a" }] });
  let runs = 0;
  const execute = async () => ({ result: ++runs });
  assert.match(await runToolLoop({ start: again, next: again, execute, maxRounds: 3 }), /stopped after 3/);
  assert.equal(runs, 3);
  const empty = async () => ({ text: "  ", functionCalls: [] });
  assert.ok((await runToolLoop({ start: empty, next: empty, execute })).length > 10);
  assert.ok((await runToolLoop({ start: again, next: empty, execute })).length > 10);
});

test("confirmations are single use, expire, and are replaced by newer ones", () => {
  let time = 0;
  const confirmations = createConfirmations({ ttlMs: 1000, now: () => time });
  const project = { id: "1", name: "P" };
  const token = confirmations.create(project);
  assert.deepEqual(confirmations.take(token), project);
  assert.equal(confirmations.take(token), null, "used once");
  const late = confirmations.create(project);
  time = 1000;
  assert.equal(confirmations.take(late), null, "expired");
  const older = confirmations.create(project);
  const newer = confirmations.create(project);
  assert.equal(confirmations.take(older), null);
  assert.deepEqual(confirmations.take(newer), project);
  assert.equal(confirmations.take("made-up"), null);
  assert.ok(`delproj:yes:${token}`.length <= 64, "fits Telegram's limit");
});

test("health answers only expected origins and hosts, and has no settings", async (t) => {
  let connected = false;
  const server = createHealthServer({ isTelegramConnected: () => connected });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => (server.closeAllConnections(), server.close()));
  const { port } = server.address();
  const ask = (path, headers = {}, method = "GET") =>
    new Promise((done, fail) => {
      http
        .request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
          let body = "";
          res.on("data", (d) => (body += d));
          res.on("end", () => done({ status: res.statusCode, headers: res.headers, body }));
        })
        .on("error", fail)
        .end();
    });

  for (const origin of ["tauri://localhost", "http://tauri.localhost", "http://localhost:1420"]) {
    const res = await ask("/health", { Origin: origin });
    assert.equal(res.status, 200);
    assert.equal(res.headers["access-control-allow-origin"], origin);
    assert.deepEqual(JSON.parse(res.body), { status: "running", telegram_connected: false });
  }
  connected = true;
  const plain = await ask("/health");
  assert.equal(JSON.parse(plain.body).telegram_connected, true);
  assert.equal(plain.headers["access-control-allow-origin"], undefined);

  for (const origin of ["https://evil.example", "null", "http://localhost:3000", "http://localhost:1420.evil.example"]) {
    const res = await ask("/health", { Origin: origin });
    assert.equal(res.status, 403);
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  }
  for (const host of ["evil.example", "127.0.0.1.evil.example", `evil.example:${port}`, "127.0.0.1:1"])
    assert.equal((await ask("/health", { Host: host })).status, 403);
  for (const host of [`localhost:${port}`, "127.0.0.1", "localhost"])
    assert.equal((await ask("/health", { Host: host })).status, 200);
  assert.equal((await ask("/settings")).status, 404);
  assert.equal((await ask("/settings", {}, "POST")).status, 404);
  assert.equal((await ask("/health", {}, "POST")).status, 405);
});

test("text is read from a real PDF, and a PDF without text gives an empty string", async () => {
  const makePdf = (draw) =>
    new Promise((done) => {
      const doc = new PDFDocument();
      const parts = [];
      doc.on("data", (d) => parts.push(d));
      doc.on("end", () => done(Buffer.concat(parts)));
      draw(doc);
      doc.end();
    });
  const buffer = await makePdf((doc) => doc.text("Hello from Kendall").addPage().text("Second page"));
  const text = await extractPdfText(buffer);
  assert.match(text, /Hello from Kendall[\s\S]*Second page/);
  assert.doesNotMatch(text, /-- \d/);
  assert.equal(buffer.subarray(0, 4).toString(), "%PDF", "the buffer is still usable");
  assert.equal(await extractPdfText(await makePdf((doc) => doc.rect(0, 0, 9, 9).fill())), "");
  await assert.rejects(extractPdfText(Buffer.from("not a pdf")));
});
