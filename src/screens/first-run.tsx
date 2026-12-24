import { useState } from "react";
import type { Filing } from "../hooks/useFiling";
import { ChooseAi } from "./first-run/choose-ai";
import { ChooseFolders } from "./first-run/choose-folders";
import { TryFile } from "./first-run/try-file";

interface FirstRunProps {
  filing: Filing;
  /** Call once the folders exist, so filing can start before step 3. */
  onFoldersReady: () => void;
  onFinish: () => void;
}

export function FirstRun({ filing, onFoldersReady, onFinish }: FirstRunProps) {
  const [step, setStep] = useState(1);

  async function foldersMade() {
    onFoldersReady();
    await filing.refreshFolders();
    setStep(2);
  }

  if (step === 1) return <ChooseFolders onDone={foldersMade} />;
  if (step === 2) return <ChooseAi onBack={() => setStep(1)} onDone={() => setStep(3)} />;
  return <TryFile filing={filing} onBack={() => setStep(2)} onFinish={onFinish} />;
}
