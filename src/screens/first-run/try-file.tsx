import { useState } from "react";
import { DropArea } from "../../components/drop-area";
import { Button } from "../../components/ui";
import type { Filing } from "../../hooks/useFiling";
import { useProvider } from "../../hooks/useProvider";
import { describeError } from "../../lib/errors";
import { setSetting } from "../../services/settings";
import { Step } from "./step";

interface TryFileProps {
  filing: Filing;
  onBack: () => void;
  onFinish: () => void;
}

export function TryFile({ filing, onBack, onFinish }: TryFileProps) {
  const provider = useProvider();
  const [name, setName] = useState<string>();
  const [error, setError] = useState<string>();

  async function add(paths: string[]) {
    if (paths.length === 0) return;
    await filing.addFiles(paths);
    setName(paths[0].split("/").pop());
  }

  async function finish() {
    try {
      await setSetting("onboarding_complete", "true");
      onFinish();
    } catch (err) {
      setError(`Kendall couldn't finish setting up. Try again. ${describeError(err)}`);
    }
  }

  function whereItWent(file: string) {
    const filed = filing.filedToday.find((move) => move.name === file && !move.undone);
    if (filed) return `${file} was added and filed in ${filed.folder}.`;
    if (filing.needsChoice.some((waiting) => waiting.name === file)) {
      return `${file} was added. Choose its folder in the Inbox.`;
    }
    const failed = filing.failed.find((waiting) => waiting.name === file);
    if (failed) return `${file} was added and stays in Dump. ${failed.detail}`;
    // Covers a file that couldn't be added, and AI trouble.
    if (filing.problem) return `${filing.problem.title}. ${filing.problem.detail}`;
    if (!provider) return `${file} was added. It waits in Dump until you set up AI in Settings.`;
    return `${file} was added. Kendall is reading it.`;
  }

  return (
    <Step
      number={3}
      title="Try it with one file"
      detail="Pick something small, like a bill or class notes."
      footer={
        <>
          <Button onClick={onBack}>Back</Button>
          <Button variant="primary" onClick={finish}>
            Finish
          </Button>
        </>
      }
    >
      <DropArea onFiles={add} />
      <p role="status" className="mt-4 text-small font-semibold wrap-anywhere empty:mt-0">
        {name && whereItWent(name)}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-small text-danger">
          {error}
        </p>
      )}
    </Step>
  );
}
