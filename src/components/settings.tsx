import { useEffect, useState } from "react";
import { AISetup } from "./ai-setup";
import { describeError } from "../lib/errors";
import { getConfig, getModel, getProvider, saveModel, type Job, type Provider } from "../services/llm";

const JOBS: { id: Job; label: string }[] = [
  { id: "sort", label: "Filing" },
  { id: "chat", label: "Answers" },
  { id: "documents", label: "Drafts" },
];

export function SettingsSection() {
  const [provider, setProvider] = useState<Provider | undefined>();
  const [models, setModels] = useState<string[]>([]);
  const [chosen, setChosen] = useState<Partial<Record<Job, string>>>({});
  const [error, setError] = useState<string | null>(null);

  async function loadModels(current: Provider | undefined) {
    setProvider(current);
    setError(null);
    if (!current) return;
    try {
      const entries = await Promise.all(JOBS.map(async ({ id }) => [id, await getModel(current, id)]));
      setChosen(Object.fromEntries(entries));
      setModels(await current.listModels(await getConfig(current)));
    } catch (err) {
      setModels([]);
      setError(describeError(err));
    }
  }

  useEffect(() => {
    getProvider()
      .then(loadModels)
      .catch((err) => setError(describeError(err)));
  }, []);

  async function choose(job: Job, model: string) {
    if (!provider) return;
    try {
      await saveModel(provider, job, model);
      setChosen((prev) => ({ ...prev, [job]: model }));
      setError(null);
    } catch (err) {
      setError(describeError(err, "Couldn't save this."));
    }
  }

  return (
    <main className="flex-1 flex flex-col bg-[#18181b] overflow-y-auto pb-12">
      <div className="max-w-2xl mx-auto w-full space-y-8">
        <h1 className="text-lg font-semibold text-white">Settings</h1>

        <section>
          <h2 className="text-sm font-bold text-[#e7e5e5] mb-3">AI</h2>
          <AISetup onConnected={loadModels} />
        </section>

        {provider && (
          <section>
            <h2 className="text-sm font-bold text-[#e7e5e5] mb-3">Models for {provider.label}</h2>
            {error && (
              <p role="alert" className="text-sm text-red-400 mb-3">
                {error}
              </p>
            )}
            <div className="border border-white/10 rounded-xl divide-y divide-white/10">
              {JOBS.map(({ id, label }) => {
                const model = chosen[id] ?? "";
                const missing = models.length > 0 && model !== "" && !models.includes(model);
                return (
                  <div key={id} className="flex items-center gap-4 px-4 py-3">
                    <label htmlFor={`model-${id}`} className="text-sm text-gray-300 w-24 shrink-0">
                      {label}
                    </label>
                    <select
                      id={`model-${id}`}
                      value={model}
                      onChange={(e) => choose(id, e.target.value)}
                      className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded px-2 py-1.5 text-sm text-white cursor-pointer"
                    >
                      {!models.includes(model) && (
                        <option value={model}>{missing ? `${model} (not available)` : model}</option>
                      )}
                      {models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
