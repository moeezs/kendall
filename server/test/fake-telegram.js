// Preloaded into the bot by boot.test.js. Telegram, the model and the embedder
// are all answered by the test over IPC, and any real network use throws.
import { createRequire, registerHooks } from "node:module";
import net from "node:net";

const require = createRequire(import.meta.url);
const { Telegram } = require("telegraf");

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const target = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (target?.host && target.host !== "127.0.0.1")
    throw new Error(`The test tried to connect to ${target.host}`);
  return connect.apply(this, args);
};

registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== "@huggingface/transformers") return next(specifier, context);
    const source = "export const pipeline = async () => async () => ({ data: [1, 0] });";
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});

let nextId = 0;
const waiting = new Map();
const queue = [];
let wake = () => {};

function askTest(message) {
  const id = ++nextId;
  process.send({ id, ...message });
  return new Promise((done, fail) => waiting.set(id, { done, fail }));
}

process.on("message", (message) => {
  if (message.update) {
    queue.push(message.update);
    wake();
    return;
  }
  const { done, fail } = waiting.get(message.id);
  waiting.delete(message.id);
  if (message.error) fail(new Error(message.error));
  else done(message.result);
});
process.channel.unref(); // the test's pipe must not keep the bot alive

Telegram.prototype.callApi = async (method, payload, controller) => {
  if (method !== "getUpdates") return askTest({ method, payload: JSON.parse(JSON.stringify(payload ?? {})) });
  if (payload.limit === 1) return []; // the offset sync on shutdown
  if (!queue.length)
    await new Promise((done, fail) => {
      wake = done;
      controller.signal.addEventListener("abort", () =>
        fail(Object.assign(new Error("aborted"), { name: "AbortError" })),
      );
    });
  return queue.splice(0);
};

globalThis.fetch = async (url, options) => {
  if (String(url).includes("/file/bot")) return new Response("same text file");
  return Response.json(await askTest({ llm: JSON.parse(options.body) }));
};
