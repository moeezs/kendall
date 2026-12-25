import { useEffect, useState } from "react";
import { Sidebar, type Screen } from "./components/sidebar";
import { useFiling, type Filing } from "./hooks/useFiling";
import { useProvider } from "./hooks/useProvider";
import { Ask } from "./screens/ask";
import { Files } from "./screens/files";
import { FirstRun } from "./screens/first-run";
import { Inbox } from "./screens/inbox";
import { Projects } from "./screens/projects";
import { Settings } from "./screens/settings";
import { TelegramSetup } from "./screens/settings/telegram-setup";
import { getSetting } from "./services/settings";
import { startTelegram } from "./services/telegram";

const FILING_LABELS: Record<Filing["status"], string> = {
  starting: "Starting",
  watching: "Watching Dump",
  paused: "Filing paused",
  failed: "Can't watch Dump",
};

export default function App() {
  const [isSetUp, setIsSetUp] = useState<boolean>();
  const [hasFolders, setHasFolders] = useState(false);
  const [screen, setScreen] = useState<Screen>("inbox");
  const [addingBot, setAddingBot] = useState(false);
  const filing = useFiling(isSetUp || hasFolders);
  const provider = useProvider();

  useEffect(() => {
    getSetting("onboarding_complete")
      .then((value) => setIsSetUp(value === "true"))
      .catch((err) => {
        console.error("Failed to read the settings:", err);
        setIsSetUp(false);
      });
  }, []);

  useEffect(() => {
    if (isSetUp) startTelegram().catch((err) => console.error("Failed to start the Telegram bot:", err));
  }, [isSetUp]);

  if (isSetUp === undefined) return null;
  if (!isSetUp) {
    return <FirstRun filing={filing} onFoldersReady={() => setHasFolders(true)} onFinish={() => setIsSetUp(true)} />;
  }

  if (addingBot) return <TelegramSetup onClose={() => setAddingBot(false)} />;

  const openSettings = () => setScreen("settings");

  return (
    <div className="flex h-screen">
      <Sidebar
        current={screen}
        onChange={setScreen}
        filingLabel={FILING_LABELS[provider ? filing.status : "paused"]}
        providerLabel={provider ? `Using ${provider.runsLocally ? "a local model" : provider.label}` : "No AI set up"}
      />
      <main className="relative min-w-0 flex-1 overflow-y-auto px-[clamp(16px,3.6vw,52px)] pt-8 pb-12">
        <div className="mx-auto max-w-235">
          {screen === "inbox" && <Inbox filing={filing} provider={provider} onOpenSettings={openSettings} />}
          {screen === "files" && <Files filing={filing} />}
          {screen === "ask" && <Ask provider={provider} onOpenSettings={openSettings} />}
          {screen === "projects" && <Projects provider={provider} onOpenSettings={openSettings} />}
          {screen === "settings" && <Settings filing={filing} onSetUpTelegram={() => setAddingBot(true)} />}
        </div>
      </main>
    </div>
  );
}
