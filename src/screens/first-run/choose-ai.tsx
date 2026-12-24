import { useEffect, useState } from "react";
import { AiSetup, findProblem } from "../../components/ai-setup";
import { Button } from "../../components/ui";
import { describeError } from "../../lib/errors";
import { getProvider, PROVIDERS, saveProvider, type Provider } from "../../services/llm";
import { Step } from "./step";

export function ChooseAi({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [chosen, setChosen] = useState<Provider>();
  const [problem, setProblem] = useState<string>();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    getProvider()
      .then((saved) => setChosen(saved ?? PROVIDERS[0]))
      .catch((err) => {
        setChosen(PROVIDERS[0]);
        setProblem(describeError(err));
      });
  }, []);

  function choose(provider: Provider) {
    setChosen(provider);
    setProblem(undefined);
  }

  async function connect() {
    if (!chosen) return;
    setChecking(true);
    setProblem(undefined);
    let found = await findProblem(chosen);
    if (!found) found = await saveProvider(chosen).then(() => undefined, describeError);
    setChecking(false);
    if (found) setProblem(found);
    else onDone();
  }

  return (
    <Step
      number={2}
      title="Choose what reads your files"
      detail="You can switch at any time in Settings."
      footer={
        <>
          <Button onClick={onBack}>Back</Button>
          <span className="flex gap-2">
            <Button variant="quiet" onClick={onDone}>
              Skip for now
            </Button>
            <Button variant="primary" disabled={checking || !chosen} onClick={connect}>
              {checking ? "Checking" : "Continue"}
            </Button>
          </span>
        </>
      }
    >
      <AiSetup chosen={chosen} onChoose={choose} problem={problem} onEdit={() => setProblem(undefined)} />
    </Step>
  );
}
