// Runs the real index.js, copied away from server/.env, against a fake Telegram.
import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import BetterSqlite3 from "better-sqlite3";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const USER = 42;

async function freePort() {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

async function until(check, what) {
  for (let i = 0; i < 500; i++) {
    const value = await check();
    if (value) return value;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

async function setUp(t) {
  const root = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), "kendall-boot-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = join(root, "server");
  const home = join(root, "home");
  fs.mkdirSync(app);
  fs.mkdirSync(home);
  for (const name of ["index.js", "package.json", "lib"])
    fs.cpSync(join(SERVER, name), join(app, name), { recursive: true });
  fs.copyFileSync(join(SERVER, "test", "fake-telegram.js"), join(app, "fake-telegram.js"));
  fs.symlinkSync(join(SERVER, "node_modules"), join(app, "node_modules"));

  // The tables the desktop app creates, from ../src/services/database.ts
  const dbPath = join(root, "kendall.db");
  const db = new BetterSqlite3(dbPath);
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT UNIQUE NOT NULL, filename TEXT NOT NULL,
      content TEXT, embedding TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE chats (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id TEXT NOT NULL, role TEXT NOT NULL,
      content TEXT NOT NULL, sources TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(chat_id) REFERENCES chats(id) ON DELETE CASCADE);
    CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE project_files (project_id TEXT NOT NULL, file_id INTEGER NOT NULL, PRIMARY KEY (project_id, file_id),
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY(file_id) REFERENCES files(id) ON DELETE CASCADE);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  const kendall = join(home, "kendall");
  const set = db.prepare("INSERT INTO settings VALUES (?, ?)");
  set.run("provider", "ollama");
  set.run("kendall_home", kendall);

  const port = await freePort();
  const start = () => {
    const child = fork(join(app, "index.js"), [], {
      cwd: app,
      silent: true,
      execArgv: ["--import", join(app, "fake-telegram.js")],
      env: {
        PATH: process.env.PATH,
        HOME: home,
        DB_PATH: dbPath,
        STATUS_PORT: String(port),
        TELEGRAM_BOT_TOKEN: "1:dummy",
        TELEGRAM_ALLOWED_USER_ID: String(USER),
      },
    });
    t.after(() => child.kill("SIGKILL"));
    const bot = { child, output: "", calls: [], prompts: [], replies: [], failSends: false };
    child.stdout.on("data", (d) => (bot.output += d));
    child.stderr.on("data", (d) => (bot.output += d));
    child.on("message", ({ id, method, payload, llm }) => {
      if (llm) {
        bot.prompts.push(llm);
        if (llm.contents) // a Gemini request
          return child.send({ id, result: { candidates: [{ content: { role: "model", parts: bot.replies.shift() } }] } });
        const message = bot.replies.shift() ?? { role: "assistant", content: "ok" };
        return child.send({ id, result: { message } });
      }
      bot.calls.push({ method, payload });
      if (method === "sendMessage" && bot.failSends) return child.send({ id, error: "blocked by the user" });
      if (method === "getMe" && bot.rejectToken) return child.send({ id, error: "401: Unauthorized" });
      const results = { getMe: { id: 1, is_bot: true, username: "test_bot" }, getFile: { file_path: "f" } };
      child.send({ id, result: results[method] ?? { message_id: id } });
    });
    return bot;
  };
  return { db, home, kendall, port, start };
}

const tools = (...calls) => ({
  role: "assistant",
  content: "",
  tool_calls: calls.map(([name, args]) => ({ function: { name, arguments: args } })),
});
const says = (content) => ({ role: "assistant", content });

test("the bot boots, runs tools, confirms deletions and shuts down", { timeout: 30000 }, async (t) => {
  const { db, home, kendall, port, start } = await setUp(t);
  const bot = start();
  await until(() => bot.output.includes("✅ Kendall Telegram bot running"), `boot: ${bot.output}`);
  const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  assert.deepEqual(health, { status: "running", telegram_connected: true });
  assert.ok(bot.calls.some((c) => c.method === "setMyCommands"));

  let updateId = 0;
  const from = { id: USER, is_bot: false, first_name: "T" };
  const chat = { id: USER, type: "private" };
  const sent = () => bot.calls.filter((c) => c.method === "sendMessage").map((c) => c.payload);
  const deliver = (body) => bot.child.send({ update: { update_id: ++updateId, ...body } });
  const message = (body) => deliver({ message: { message_id: ++updateId, date: 0, from, chat, ...body } });
  const say = async (text, expected) => {
    const isCommand = text.startsWith("/");
    const before = sent().length;
    message({ text, entities: isCommand ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }] : [] });
    return until(() => sent().slice(before).find((m) => m.text.includes(expected)), `a reply with "${expected}": ${bot.output}`);
  };
  const press = async (data, expected) => {
    deliver({ callback_query: { id: "1", from, chat_instance: "1", data, message: { message_id: 1, date: 0, chat } } });
    return until(
      () => bot.calls.find((c) => c.method === "editMessageText" && c.payload.text.includes(expected)),
      `an edit with "${expected}": ${bot.output}`,
    );
  };
  const projects = () => db.prepare("SELECT name FROM projects ORDER BY name").all().map((p) => p.name);

  await t.test("parallel calls each get a result, and unsafe names are refused", async () => {
    bot.replies = [
      tools(["create_project", { name: "Alpha" }], ["create_project", { name: "../../../Documents" }], ["create_project", { name: "Beta" }]),
      says("Made two."),
    ];
    await say("set things up", "Made two.");
    assert.deepEqual(projects(), ["Alpha", "Beta"]);
    assert.deepEqual(fs.readdirSync(join(kendall, "Projects")).sort(), ["Alpha", "Beta"]);
    const results = bot.prompts.at(-1).messages.filter((m) => m.role === "tool").map((m) => JSON.parse(m.content));
    assert.equal(results.length, 3);
    assert.match(results[1].error, /can't be used/);
    const asked = bot.prompts[0].messages.filter((m) => m.content.includes("set things up"));
    assert.equal(asked.length, 1, "the message is sent once");
    await say("/newproject ../evil", "can't be used");
  });

  await t.test("deleting waits for the button, which works once", async () => {
    bot.replies = [tools(["delete_project", { name: "Alpha" }]), says("Press the button.")];
    await say("delete alpha", "Press the button.");
    assert.deepEqual(projects(), ["Alpha", "Beta"]);
    const ask = sent().find((m) => m.text.startsWith('Delete the project "Alpha"?'));
    const [yes] = ask.reply_markup.inline_keyboard[0];
    const token = yes.callback_data.split(":")[2];
    assert.ok(!JSON.stringify(bot.prompts).includes(token), "the model never sees the token");
    await press(yes.callback_data, "in the Trash");
    assert.deepEqual(projects(), ["Beta"]);
    assert.deepEqual(fs.readdirSync(join(home, ".Trash")), ["Alpha"]);
    await press(yes.callback_data, "expired or was already used");

    const { reply_markup } = await say("/deleteproject beta", 'Delete the project "Beta"?');
    await press(reply_markup.inline_keyboard[0][1].callback_data, "Cancelled");
    assert.deepEqual(projects(), ["Beta"]);
  });

  await t.test("an unsafe existing row is removed without touching the disk", async () => {
    const target = join(home, "Documents");
    fs.mkdirSync(target);
    db.prepare("INSERT INTO projects (id, name) VALUES ('bad', '../../Documents')").run();
    const { reply_markup, text } = await say("/deleteproject ../../Documents", "Delete the project");
    assert.match(text, /left alone/);
    await press(reply_markup.inline_keyboard[0][0].callback_data, "No files were touched");
    assert.deepEqual(projects(), ["Beta"]);
    assert.ok(fs.existsSync(target));
  });

  await t.test("a reply after start_new_chat stays in the old chat", async () => {
    bot.replies = [tools(["start_new_chat", {}]), says("Fresh start.")];
    await say("start over", "Fresh start.");
    await until(() => db.prepare("SELECT 1 FROM messages WHERE content = 'Fresh start.' AND chat_id = 'telegram-bot'").get(), "the saved reply");
    const newChats = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE chat_id != 'telegram-bot'").get();
    assert.equal(newChats.n, 0);
  });

  await t.test("uploads with the same name are both kept", async () => {
    for (const name of ["notes.txt", "notes (2).txt"]) {
      message({ document: { file_id: "f", file_unique_id: "f", file_name: "notes.txt", file_size: 14 } });
      await until(() => sent().some((m) => m.text.includes(`indexed "${name}"`)), name);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM files").get().n, 2);
    assert.deepEqual(fs.readdirSync(join(kendall, "Kendall", "Files")).sort(), ["notes (2).txt", "notes.txt"]);
  });

  await t.test("Gemini gets one response per call too", async () => {
    db.exec("INSERT OR REPLACE INTO settings VALUES ('provider', 'gemini'), ('gemini_api_key', 'dummy')");
    bot.replies = [
      [{ functionCall: { name: "list_projects", args: {} } }, { functionCall: { name: "unlink_file", args: {} } }],
      [{ text: "Gemini done." }],
    ];
    await say("list things", "Gemini done.");
    const parts = bot.prompts.at(-1).contents.at(-1).parts;
    assert.deepEqual(parts.map((p) => p.functionResponse.name), ["list_projects", "unlink_file"]);
    db.exec("UPDATE settings SET value = 'ollama' WHERE key = 'provider'");
  });

  await t.test("an error inside a command is reported, not fatal", async () => {
    db.exec("ALTER TABLE projects RENAME TO hidden");
    await say("/projects", "I ran into an issue");
    db.exec("ALTER TABLE hidden RENAME TO projects");
    await say("/projects", "Beta");
  });

  await t.test("a failed send does not stop the bot", async () => {
    bot.failSends = true;
    const before = sent().length;
    message({ text: "hello" });
    await until(() => sent().length > before && bot.output.includes("Could not send a reply"), "the failure");
    bot.failSends = false;
    await say("still there?", "ok");
  });

  await t.test("a second copy on the same port exits with a clear message", async () => {
    const second = start();
    const [code] = await once(second.child, "close");
    assert.equal(code, 1);
    assert.match(second.output, /already in use/);
    assert.doesNotMatch(second.output, /\n\s+at /);
    assert.deepEqual(second.calls, [], "it never reached Telegram");
  });

  bot.child.kill("SIGTERM");
  const [code] = await once(bot.child, "close");
  assert.equal(code, 0);
});

test("a refused token ends the process with a message, not a stack trace", { timeout: 30000 }, async (t) => {
  const { start } = await setUp(t);
  const bot = start();
  bot.rejectToken = true;
  const [code] = await once(bot.child, "close");
  assert.equal(code, 1);
  assert.match(bot.output, /Telegram bot stopped: 401/);
  assert.doesNotMatch(bot.output, /bot running|\n\s+at /);
});
