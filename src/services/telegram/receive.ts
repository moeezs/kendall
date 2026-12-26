import { saveNewFile } from "../../lib/newFile";
import { getDumpPath } from "../../lib/paths";
import { canSort, onOutcome } from "../filing";
import type { TelegramMessage } from "./api";
import type { Chat } from "./chat";

const MAX_DOWNLOAD = 20 * 1024 * 1024;

function photoName(seconds: number): string {
  // Swedish dates look like 2026-12-24 13:05.
  const time = new Date(seconds * 1000).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
  return `photo ${time.replace(" ", " at ").replace(":", ".")}.jpg`;
}

/** Puts a file or photo in Dump, where filing picks it up, and passes on what became of it. */
export async function receiveFile(
  { document, photo, date }: TelegramMessage,
  chat: Chat,
  onSaved: () => Promise<void>,
) {
  const file = document ?? photo![photo!.length - 1];
  if ((file.file_size ?? 0) > MAX_DOWNLOAD) {
    return chat.say("That file is over 20 MB, the most a bot can receive. Add it on your Mac instead.");
  }
  const data = await chat.download(file.file_id);
  const wantedName = document ? (document.file_name ?? "Document") : photoName(date);
  const path = await saveNewFile(await getDumpPath(), wantedName.normalize("NFC"), data);
  await onSaved();
  const name = path.split("/").pop();

  const replied = canSort().then((sorts) =>
    chat.say(
      sorts
        ? `Got it. Kendall is filing ${name}.`
        : `Got it. ${name} waits in Dump until filing is on and an AI is set up in Kendall.`,
    ),
  );
  onOutcome(path, (news) => {
    replied
      .then(() => chat.say(news))
      .catch((err) => {
        if (!chat.signal.aborted) console.error("Failed to send filing news to Telegram:", err);
      });
  });
  await replied;
}
