import "./App.css";
import { useEffect, useState } from "react";
import { Briefcase, Database, Home, MessageCircle, Settings } from "lucide-react";
import { ChatSection } from "@/components/chat";
import { DbSection } from "@/components/db";
import { HomeSection } from "@/components/home";
import { OnboardingWizard } from "@/components/onboarding";
import { SettingsSection } from "@/components/settings";
import { NavBar } from "@/components/ui/navbar";
import { WorkSection } from "@/components/work";
import { useFileSorting } from "./hooks/useFileSorting";
import { getSetting, initSettings } from "./services/settings";

const NAV_ITEMS = [
  { name: "Home", url: "#", icon: Home },
  { name: "Chat", url: "#", icon: MessageCircle },
  { name: "Work", url: "#", icon: Briefcase },
  { name: "DB", url: "#", icon: Database },
  { name: "Settings", url: "#", icon: Settings },
];

async function isOnboardingComplete(): Promise<boolean> {
  try {
    await initSettings();
    return (await getSetting("onboarding_complete")) === "true";
  } catch (err) {
    console.error("Failed to check onboarding state:", err);
    return false;
  }
}

function LoadingScreen() {
  return (
    <div className="h-screen w-screen bg-[#18181b] flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <img src="/kendall.svg" alt="Kendall" className="h-16 w-16" />
        <p className="text-[#acabab] text-sm animate-pulse">Loading...</p>
      </div>
    </div>
  );
}

function App() {
  const [onboardingComplete, setOnboardingComplete] = useState<boolean | null>(null);
  const [activeTab, setActiveTab] = useState("Home");
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const { folders, setFolders, logs, setLogs, watchStatus } = useFileSorting(onboardingComplete === true);

  useEffect(() => {
    isOnboardingComplete().then(setOnboardingComplete);
  }, []);

  function openChat(id: string) {
    setActiveChatId(id);
    setActiveTab("Chat");
  }

  function forgetChat(id: string) {
    setActiveChatId((current) => (current === id ? null : current));
  }

  if (onboardingComplete === null) return <LoadingScreen />;
  if (!onboardingComplete) return <OnboardingWizard onComplete={() => setOnboardingComplete(true)} />;

  return (
    <div className="bg-[#18181b] text-[#e7e5e5] h-screen w-screen overflow-hidden flex flex-col font-sans selection:bg-[#adc6ff]/30">
      <NavBar items={NAV_ITEMS} activeTab={activeTab} setActiveTab={setActiveTab} />

      <div className="pt-20 px-8 flex-1 flex gap-10 overflow-hidden">
        {activeTab === "Home" && (
          <HomeSection
            watchStatus={watchStatus}
            logs={logs}
            setLogs={setLogs}
            activeFolders={folders}
            setActiveFolders={setFolders}
          />
        )}
        {activeTab === "Chat" && <ChatSection activeChatId={activeChatId} setActiveChatId={setActiveChatId} />}
        {activeTab === "Work" && <WorkSection />}
        {activeTab === "DB" && <DbSection onOpenChat={openChat} onChatDeleted={forgetChat} />}
        {activeTab === "Settings" && <SettingsSection />}
      </div>
    </div>
  );
}

export default App;
