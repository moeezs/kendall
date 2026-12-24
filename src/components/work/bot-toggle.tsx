import { useEffect, useRef, useState } from "react";
import { describeError } from "../../lib/errors";
import { getBotStatus, startBot, stopBot, type BotStatus } from "../../lib/native";

const PORT = 3721;
const POLL_MS = 3000;
const POLL_MS_WHILE_STARTING = 1000;

type BotState = BotStatus | "stopping" | "unknown";

const LABELS: Partial<Record<BotState, string>> = {
  running: `Bot · :${PORT}`,
  starting: "Starting…",
  stopping: "Stopping…",
};

const DOT_COLORS: Record<BotState, string> = {
  running: "bg-green-400",
  stopped: "bg-red-400",
  starting: "bg-yellow-400 animate-pulse",
  stopping: "bg-yellow-400 animate-pulse",
  failed: "bg-red-400",
  external: "bg-red-400",
  portInUse: "bg-red-400",
  unknown: "bg-gray-400",
};

const PROBLEMS: Partial<Record<BotState, string>> = {
  failed: "The bot stopped unexpectedly. Check the Telegram token and user ID in Settings.",
  external: `Port ${PORT} is in use by a Kendall bot this app didn't start. Stop it where you started it.`,
  portInUse: `Port ${PORT} is in use by another program. Quit that program to use the bot.`,
};

const TOOLTIPS: Partial<Record<BotState, string>> = {
  running: `Telegram bot running on port ${PORT} — click to stop`,
  starting: "Telegram bot starting — click to stop",
  stopped: "Telegram bot stopped — click to start",
  failed: "Telegram bot stopped — click to start",
};

async function readStatus(): Promise<BotState> {
  try {
    return await getBotStatus();
  } catch (err) {
    console.error("Failed to read the bot status:", err);
    return "unknown";
  }
}

export function BotToggle() {
  const [status, setStatus] = useState<BotState>("unknown");
  const [error, setError] = useState<string | null>(null);
  const isSwitching = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      const latest = await readStatus();
      if (cancelled) return;
      if (!isSwitching.current) setStatus(latest);
      timer = setTimeout(poll, latest === "starting" ? POLL_MS_WHILE_STARTING : POLL_MS);
    }

    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  async function toggle() {
    if (isSwitching.current) return;
    isSwitching.current = true;
    setError(null);

    const isOn = status === "running" || status === "starting";
    setStatus(isOn ? "stopping" : "starting");
    try {
      await (isOn ? stopBot() : startBot());
    } catch (err) {
      setError(describeError(err));
    }
    isSwitching.current = false;
    setStatus(await readStatus());
  }

  const problem = PROBLEMS[status] ?? error;
  const canToggle = status in TOOLTIPS;

  return (
    <div className="shrink-0 mt-3 pt-3 pb-3 border-t border-[#474848]/20">
      {problem && <p className="text-xs text-red-400 bg-red-500/10 px-3 py-2 rounded-lg mb-2">{problem}</p>}
      <button
        onClick={canToggle ? toggle : undefined}
        title={TOOLTIPS[status] ?? ""}
        className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium select-none transition-colors ${
          canToggle ? "cursor-pointer hover:bg-[#202022]" : "cursor-default"
        }`}
      >
        <span className={`inline-block w-2 h-2 rounded-full ${DOT_COLORS[status]} shrink-0`} />
        <span className="text-[#acabab] truncate">{LABELS[status] ?? "Bot offline"}</span>
      </button>
    </div>
  );
}
