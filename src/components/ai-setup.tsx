import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { describeError } from "../lib/errors";
import {
  getConfig,
  getModel,
  onAIChanged,
  PROVIDERS,
  saveConfig,
  saveModel,
  type Job,
  type Provider,
  type ProviderConfig,
} from "../services/llm";
import { Banner, Button, ChoiceCard, ExternalLink, Select, TextField } from "./ui";

export const JOBS: Job[] = ["sort", "chat", "documents"];

let saving = Promise.resolve();

/** Saves in order, so a test started right after typing reads what was typed. */
function save(write: () => Promise<void>, onError: (message: string) => void) {
  saving = saving.then(write).catch((err) => onError(describeError(err)));
  return saving;
}

/** Why the provider can't be used, or undefined if it works. */
export async function findProblem(provider: Provider): Promise<string | undefined> {
  await saving;
  try {
    const config = await getConfig(provider);
    await provider.check(config);
    if (!provider.runsLocally) return;
    const installed = await provider.listModels(config);
    const chosen = await Promise.all(JOBS.map((job) => getModel(provider, job)));
    if (!chosen.every((model) => installed.includes(model))) return "Choose an installed model.";
  } catch (err) {
    return describeError(err);
  }
}

interface AiSetupProps {
  chosen: Provider | undefined;
  onChoose: (provider: Provider) => void;
  /** From a test made outside, such as the Continue button. */
  problem?: string;
  onEdit?: () => void;
}

export function AiSetup({ chosen, onChoose, problem, onEdit }: AiSetupProps) {
  const hasFields = chosen?.fields.some((field) => !field.hidden);

  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {PROVIDERS.map((provider) => (
          <ChoiceCard
            key={provider.id}
            title={provider.label}
            detail={provider.description}
            chosen={provider.id === chosen?.id}
            onChoose={() => onChoose(provider)}
          />
        ))}
      </div>
      {chosen && (
        <div key={chosen.id} className="mt-4">
          {hasFields && <Fields provider={chosen} problem={problem} onEdit={onEdit} />}
          {chosen.runsLocally && <ModelPicker provider={chosen} />}
          {chosen.runsLocally && problem && (
            <p role="alert" className="mt-2 text-small text-danger">
              {problem}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Note({ provider }: { provider: Provider }) {
  return (
    <p className="mt-2 text-small text-muted">
      {provider.note} <ExternalLink url={provider.link.url}>{provider.link.label}</ExternalLink>
    </p>
  );
}

function Fields({ provider, problem, onEdit }: { provider: Provider; problem?: string; onEdit?: () => void }) {
  const [config, setConfig] = useState<ProviderConfig>();
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ error?: string }>();
  const fields = provider.fields.filter((field) => !field.hidden);
  const error = problem ?? result?.error;
  const works = result && !error;

  useEffect(() => {
    getConfig(provider)
      .then(setConfig)
      .catch((err) => setResult({ error: describeError(err) }));
  }, [provider]);

  const persist = () =>
    config &&
    save(
      () => saveConfig(provider, config),
      (message) => setResult({ error: message }),
    );

  async function test() {
    setTesting(true);
    setResult(undefined);
    onEdit?.();
    await persist();
    setResult({ error: await findProblem(provider) });
    setTesting(false);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        test();
      }}
    >
      {fields.map((field, i) => (
        <TextField
          key={field.key}
          id={`${provider.id}-${field.key}`}
          label={field.label}
          type={field.secret ? "password" : "text"}
          spellCheck={false}
          placeholder={field.placeholder}
          disabled={!config}
          value={config?.[field.key] ?? ""}
          error={i === 0 ? error : undefined}
          onChange={(event) => {
            setConfig({ ...config, [field.key]: event.target.value });
            setResult(undefined);
            onEdit?.();
          }}
          onBlur={persist}
          action={
            i === fields.length - 1 && (
              <Button type="submit" disabled={testing || !config}>
                {testing ? "Testing" : "Test"}
              </Button>
            )
          }
        />
      ))}
      <p role="status" className={works ? "mt-1.5 text-small font-semibold" : "sr-only"}>
        {testing ? "Testing the key" : works ? "Key works" : error}
      </p>
      {!error && !works && <Note provider={provider} />}
    </form>
  );
}

function ModelPicker({ provider }: { provider: Provider }) {
  const [installed, setInstalled] = useState<string[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string>();

  const readChosen = () =>
    Promise.all(JOBS.map((job) => getModel(provider, job)))
      .then(setChosen)
      .catch((err) => setError(describeError(err)));

  async function load() {
    setInstalled(undefined);
    try {
      setInstalled(await provider.listModels(await getConfig(provider)));
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }

  useEffect(() => {
    load();
    readChosen();
    return onAIChanged(readChosen);
  }, [provider]);

  if (offline && provider.offline) {
    return (
      <Banner title={provider.offline.title} detail={provider.offline.detail}>
        <Button onClick={() => openUrl(provider.link.url)}>{provider.link.label}</Button>
        <Button variant="primary" onClick={load}>
          Check again
        </Button>
      </Banner>
    );
  }

  const differs = new Set(chosen).size > 1;
  const value = !differs && installed?.includes(chosen[0]) ? chosen[0] : "";

  function choose(model: string) {
    setError(undefined);
    save(async () => {
      for (const job of JOBS) await saveModel(provider, job, model);
    }, setError);
  }

  return (
    <div>
      <label htmlFor="model" className="font-semibold">
        Model
      </label>
      <div className="mt-1.5 flex gap-2">
        <Select
          id="model"
          className="w-full min-w-0 border-line-input! font-normal!"
          disabled={!installed}
          value={value}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="" disabled>
            {differs ? "A different model for each job" : "Choose an installed model"}
          </option>
          {installed?.map((model) => (
            <option key={model}>{model}</option>
          ))}
        </Select>
        <Button onClick={load}>Refresh</Button>
      </div>
      {installed?.length === 0 && (
        <p role="status" className="mt-2 text-small font-semibold">
          Ollama has no models yet. Download one, then press Refresh.{" "}
          {provider.modelsUrl && <ExternalLink url={provider.modelsUrl}>Ollama's models</ExternalLink>}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-small text-danger">
          {error}
        </p>
      )}
      <Note provider={provider} />
    </div>
  );
}
