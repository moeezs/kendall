import { useEffect, useState } from "react";
import { JOBS } from "../../components/ai-setup";
import { Button, Card, Dialog, Row, Select } from "../../components/ui";
import { describeError } from "../../lib/errors";
import { getConfig, getModel, saveModel, type Job, type Provider } from "../../services/llm";

const JOB_NAMES: Record<Job, string> = { sort: "Filing", chat: "Ask", documents: "Writing" };
const TITLE = "Different model for each job";
const DETAIL = "Use one model for filing and another for writing";

export function JobModels({ provider }: { provider: Provider }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Card>
        <Row name={TITLE} detail={DETAIL}>
          <Button onClick={() => setOpen(true)} aria-label="Set up a different model for each job">
            Set up
          </Button>
        </Row>
      </Card>
      {open && <ModelsDialog provider={provider} onClose={() => setOpen(false)} />}
    </>
  );
}

function ModelsDialog({ provider, onClose }: { provider: Provider; onClose: () => void }) {
  const [models, setModels] = useState<string[]>();
  const [chosen, setChosen] = useState<Partial<Record<Job, string>>>({});
  const [error, setError] = useState<string>();

  useEffect(() => {
    async function load() {
      const current = await Promise.all(JOBS.map(async (job) => [job, await getModel(provider, job)]));
      setChosen(Object.fromEntries(current));
      setModels(await provider.listModels(await getConfig(provider)));
    }
    load().catch((err) => setError(describeError(err)));
  }, [provider]);

  const ready = models && JOBS.every((job) => models.includes(chosen[job] ?? ""));

  async function save() {
    try {
      for (const job of JOBS) await saveModel(provider, job, chosen[job]!);
      onClose();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <Dialog
      title={TITLE}
      detail={DETAIL}
      onClose={onClose}
      action={
        <Button variant="primary" disabled={!ready} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {JOBS.map((job) => (
          <label key={job} className="flex flex-col gap-1.5 font-semibold">
            {JOB_NAMES[job]}
            <Select
              className="font-normal!"
              disabled={!models}
              value={models?.includes(chosen[job] ?? "") ? chosen[job] : ""}
              onChange={(event) => setChosen({ ...chosen, [job]: event.target.value })}
            >
              <option value="" disabled>
                Choose a model
              </option>
              {models?.map((model) => (
                <option key={model}>{model}</option>
              ))}
            </Select>
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-small text-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}
