import { useState } from "react";
import { AskDemo } from "./components/AskDemo";
import { DraftDemo } from "./components/DraftDemo";
import { Faq } from "./components/Faq";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { InstallSteps } from "./components/InstallSteps";
import { Privacy } from "./components/Privacy";
import { UndoDemo } from "./components/UndoDemo";
import { useRelease } from "./useRelease";

export default function App() {
  const release = useRelease();
  const [steps, setSteps] = useState<"downloading" | "help">();
  const onDownload = () => setSteps("downloading");

  return (
    <>
      <Hero release={release} onDownload={onDownload} />
      <main>
        <AskDemo />
        <UndoDemo />
        <DraftDemo />
        <Privacy />
        <Faq onHelp={() => setSteps("help")} />
      </main>
      <Footer release={release} onDownload={onDownload} />
      {steps && (
        <InstallSteps
          downloadUrl={steps === "downloading" ? release.url : undefined}
          onClose={() => setSteps(undefined)}
        />
      )}
    </>
  );
}
