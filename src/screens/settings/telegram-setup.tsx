import { useEffect, useState, type ComponentProps } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button, ExternalLink, TextField } from "../../components/ui";
import { describeError } from "../../lib/errors";
import { checkToken, newPairingCode, pair, PairingExpired, pairingLink, type BotInfo } from "../../services/telegram";
import { Step } from "../first-run/step";

const BOTFATHER = "https://t.me/BotFather";

function TelegramStep(props: Omit<ComponentProps<typeof Step>, "heading" | "total">) {
  return <Step heading={<span className="text-[19px] font-bold">Telegram</span>} total={4} {...props} />;
}

function QrCode({ url, label }: { url: string; label: string }) {
  return (
    <div className="size-42 flex-none overflow-hidden rounded-card border-2 border-line">
      <QRCodeSVG value={url} title={label} size={164} marginSize={4} fgColor="#291c14" bgColor="#ffffff" />
    </div>
  );
}

export function TelegramSetup({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(1);
  const [token, setToken] = useState("");
  const [bot, setBot] = useState<BotInfo>();

  if (step === 1) return <MakeBot onBack={onClose} onNext={() => setStep(2)} />;
  if (step === 2) {
    return (
      <PasteToken
        token={token}
        onToken={setToken}
        onBack={() => setStep(1)}
        onNext={(found) => {
          setBot(found);
          setStep(3);
        }}
      />
    );
  }
  if (step === 3) {
    return <PairPhone token={token.trim()} bot={bot!} onBack={() => setStep(2)} onPaired={() => setStep(4)} />;
  }
  return <Connected onDone={onClose} />;
}

function MakeBot({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  return (
    <TelegramStep
      number={1}
      focusTitle
      title="Make your bot"
      detail="Telegram gives every bot a secret token. Getting one takes a minute."
      footer={
        <>
          <Button onClick={onBack}>Not now</Button>
          <Button variant="primary" onClick={onNext}>
            I have a token
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-5.5">
        <QrCode url={BOTFATHER} label="QR code to @BotFather" />
        <div className="flex-[1_1_240px]">
          <ol className="grid list-decimal gap-2.5 pl-5.5">
            <li>
              Open @BotFather and send <b>/newbot</b>.
            </li>
            <li>Pick a name, like Kendall.</li>
            <li>Copy the token it sends you.</li>
          </ol>
          <p className="mt-3.5">
            <ExternalLink url={BOTFATHER}>Open Telegram</ExternalLink>
          </p>
        </div>
      </div>
      <p className="mt-5 text-small text-muted">Messages with a bot pass through Telegram.</p>
    </TelegramStep>
  );
}

interface PasteTokenProps {
  token: string;
  onToken: (token: string) => void;
  onBack: () => void;
  onNext: (bot: BotInfo) => void;
}

function PasteToken({ token, onToken, onBack, onNext }: PasteTokenProps) {
  const [result, setResult] = useState<{ token: string; bot?: BotInfo; error?: string }>();
  const trimmed = token.trim();
  const current = result?.token === trimmed ? result : undefined;
  const checking = trimmed !== "" && !current;

  useEffect(() => {
    if (!checking) return;
    let stale = false;
    const timer = setTimeout(() => {
      checkToken(trimmed).then(
        (bot) => !stale && setResult({ token: trimmed, bot }),
        (err) => !stale && setResult({ token: trimmed, error: describeError(err) }),
      );
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [trimmed, checking]);

  const checkAgain = () => setResult(undefined);
  const found = current?.bot && `Found your bot: ${current.bot.name} (@${current.bot.username})`;

  return (
    <TelegramStep
      number={2}
      title="Paste the token"
      detail="Kendall checks it right away."
      footer={
        <>
          <Button onClick={onBack}>Back</Button>
          <Button variant="primary" disabled={!current?.bot} onClick={() => onNext(current!.bot!)}>
            Continue
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (current?.bot) onNext(current.bot);
          else checkAgain();
        }}
      >
        <TextField
          id="telegram-token"
          label="Bot token"
          type="password"
          spellCheck={false}
          autoFocus
          value={token}
          error={current?.error}
          action={current?.error && <Button onClick={checkAgain}>Try again</Button>}
          onChange={(event) => onToken(event.target.value)}
        />
        <p role="status" className={current?.error ? "sr-only" : "mt-2 font-semibold wrap-anywhere"}>
          {checking ? "Checking" : (found ?? current?.error)}
        </p>
      </form>
    </TelegramStep>
  );
}

interface PairPhoneProps {
  token: string;
  bot: BotInfo;
  onBack: () => void;
  onPaired: () => void;
}

function PairPhone({ token, bot, onBack, onPaired }: PairPhoneProps) {
  const [code, setCode] = useState(newPairingCode);
  const [problem, setProblem] = useState<{ expired: boolean; error: string }>();
  const link = pairingLink(bot, code);

  useEffect(() => {
    const controller = new AbortController();
    // Waiting a tick means StrictMode's throwaway run never starts a second pairing.
    const start = setTimeout(() => {
      pair(token, bot, code, controller.signal).then(
        () => !controller.signal.aborted && onPaired(),
        (err) => {
          if (controller.signal.aborted) return;
          setProblem({ expired: err instanceof PairingExpired, error: describeError(err) });
        },
      );
    });
    return () => {
      clearTimeout(start);
      controller.abort();
    };
  }, [code]);

  function renew() {
    setProblem(undefined);
    setCode(newPairingCode());
  }

  return (
    <TelegramStep
      number={3}
      focusTitle
      title="Say hi from your phone"
      detail="The first phone to connect becomes the only one the bot answers."
      footer={
        <>
          <Button onClick={onBack}>Back</Button>
          <Button onClick={renew}>Get a new code</Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-5.5">
        <QrCode url={link} label="QR code to your bot" />
        <div className="flex-[1_1_240px]">
          <p>
            Scan the code, then tap <b>Start</b> in Telegram.
          </p>
          <p className="mt-2">
            <ExternalLink url={link}>Open Telegram on this Mac</ExternalLink>
          </p>
          {problem && !problem.expired ? (
            <p role="alert" className="mt-3.5 text-small text-danger">
              {problem.error}
            </p>
          ) : (
            <p role="status" className="mt-3.5 font-semibold">
              {problem ? "Still waiting for your message" : "Waiting for your message"}
            </p>
          )}
        </div>
      </div>
      <p className="mt-5 text-small text-muted">
        {problem?.expired ? "This code has expired. Get a new one." : "This code works once and expires in 10 minutes."}
      </p>
    </TelegramStep>
  );
}

function Connected({ onDone }: { onDone: () => void }) {
  return (
    <TelegramStep
      number={4}
      focusTitle
      title="You're connected"
      detail="Kendall just sent a message to your phone."
      footer={
        <Button variant="primary" className="ml-auto" onClick={onDone}>
          Done
        </Button>
      }
    >
      <p>Send it a file or ask a question. It answers while this Mac is awake and Kendall is open.</p>
    </TelegramStep>
  );
}
