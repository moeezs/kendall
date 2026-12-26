import { useState } from "react";
import { AiSetup } from "../components/ai-setup";
import { PageHeader, Section } from "../components/ui";
import type { Filing } from "../hooks/useFiling";
import { useProvider } from "../hooks/useProvider";
import { describeError } from "../lib/errors";
import { saveProvider, type Provider } from "../services/llm";
import { FilingSettings } from "./settings/filing";
import { JobModels } from "./settings/job-models";
import { TelegramSettings } from "./settings/telegram";

export function Settings({ filing, onSetUpTelegram }: { filing: Filing; onSetUpTelegram: () => void }) {
  const provider = useProvider();
  const [error, setError] = useState<string>();

  function choose(next: Provider) {
    setError(undefined);
    saveProvider(next).catch((err) => setError(`Couldn't save your choice. ${describeError(err)}`));
  }

  return (
    <>
      <PageHeader title="Settings" detail="Changes are saved as you make them." />
      <section>
        <h2 className="mb-2.5 text-section">AI model</h2>
        <AiSetup chosen={provider} onChoose={choose} />
        {error && (
          <p role="alert" className="mt-2 text-small text-danger">
            {error}
          </p>
        )}
      </section>
      <FilingSettings filing={filing} />
      <TelegramSettings onSetUp={onSetUpTelegram} />
      {provider && (
        <Section title="App">
          <JobModels key={provider.id} provider={provider} />
        </Section>
      )}
    </>
  );
}
