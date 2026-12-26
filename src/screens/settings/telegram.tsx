import { useEffect, useState } from "react";
import { Banner, Button, Card, Dialog, Row, Section } from "../../components/ui";
import { useTelegram } from "../../hooks/useTelegram";
import { describeError } from "../../lib/errors";
import { disconnect, sendTest, turnOff, turnOn, type BotStatus } from "../../services/telegram";

const DETAILS: Record<BotStatus, string> = {
  off: "Off. Messages wait for up to a day.",
  starting: "Starting",
  on: "On while Kendall is open and this Mac is awake",
  offline: "Can't reach Telegram. Kendall keeps trying.",
  stopped: "Not answering",
  conflict: "Not answering",
  rejected: "Not answering",
};

const PROBLEMS: Partial<Record<BotStatus, { title: string; detail: string; retry?: string }>> = {
  stopped: { title: "The bot stopped", detail: "Kendall tried to start it again and couldn't.", retry: "Start again" },
  conflict: {
    title: "This bot is already running somewhere else",
    detail: "Stop it there first, then start it here.",
    retry: "Try again",
  },
  rejected: {
    title: "Telegram didn't accept the bot's token",
    detail: "Disconnect it, then set it up again with a new token.",
  },
};

export function TelegramSettings({ onSetUp }: { onSetUp: () => void }) {
  const { loaded, bot, status } = useTelegram();
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sent, setSent] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const problem = PROBLEMS[status];

  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(timer);
  }, [sent]);

  async function run(setRunning: (running: boolean) => void, action: () => Promise<void>) {
    setRunning(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      setError(describeError(err));
    }
    setRunning(false);
  }

  const test = () =>
    run(setTesting, async () => {
      await sendTest();
      setSent(true);
    });

  const toggle = () => run(setBusy, status === "off" ? turnOn : turnOff);

  async function forget() {
    await run(setBusy, disconnect);
    setAsking(false);
  }

  if (!loaded) return null;

  return (
    <Section title="Telegram">
      {!bot ? (
        <Card>
          <Row name="Ask Kendall from your phone" detail="Uses your own Telegram bot. Setup takes about three minutes.">
            <Button onClick={onSetUp} aria-label="Set up Telegram">
              Set up
            </Button>
          </Row>
        </Card>
      ) : (
        <>
          {problem && (
            <Banner title={problem.title} detail={problem.detail}>
              {problem.retry && (
                <Button onClick={() => run(setBusy, turnOn)} disabled={busy}>
                  {problem.retry}
                </Button>
              )}
            </Banner>
          )}
          <Card>
            <Row icon="chat" name={bot.name} detail={`@${bot.username}, connected`}>
              <Button onClick={test} disabled={busy || testing || sent}>
                {sent ? "Sent" : "Send a test"}
              </Button>
              <Button onClick={() => setAsking(true)} disabled={busy}>
                Disconnect
              </Button>
            </Row>
            <Row name="Answer messages" detail={DETAILS[status]}>
              <Button onClick={toggle} disabled={busy}>
                {status === "off" ? "Turn on" : "Turn off"}
              </Button>
            </Row>
          </Card>
          {status !== "off" && (
            <p className="mt-2 text-small text-muted">You can close the window. Kendall stays in the menu bar.</p>
          )}
        </>
      )}
      <p role="status" className="sr-only">
        {sent && "Sent"}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-small text-danger">
          {error}
        </p>
      )}
      {asking && bot && (
        <Dialog
          title="Disconnect Telegram?"
          detail="Your bot stops answering and Kendall forgets its token. You can connect it again later."
          onClose={() => setAsking(false)}
          action={
            <Button variant="danger" onClick={forget} disabled={busy}>
              Disconnect
            </Button>
          }
        />
      )}
    </Section>
  );
}
