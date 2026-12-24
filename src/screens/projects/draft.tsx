import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, Dialog, Row, RowStatus, TextField } from "../../components/ui";
import { count, describeDay } from "../../lib/dates";
import type { Draft, Section } from "../../services/documents";
import type { SavedDraft } from "../../services/projects";
import type { Job } from "./writing";

function useSecondsUntil(time?: number): number | undefined {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!time) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [time]);

  return time ? Math.max(1, Math.ceil((time - now) / 1000)) : undefined;
}

export function WritingRows({ job, providerLabel }: { job: Job; providerLabel: string }) {
  const seconds = useSecondsUntil(job.waitUntil);
  const sections = job.draft?.sections ?? [];
  const current = sections.findIndex((section) => !section.text);
  const slowDown = `${providerLabel} asked Kendall to slow down`;
  const waiting = seconds && `Waiting ${count(seconds, "second")}`;

  function describe({ text, from }: Section, index: number) {
    if (text) return { detail: from ? `Written from ${from}` : "Written", status: "Done" };
    if (index !== current) return { detail: "Not started", status: "Next" };
    return waiting ? { detail: slowDown, status: waiting } : { detail: "In progress", status: "Writing" };
  }

  const planning = waiting ? slowDown : "Planning the sections";

  return (
    <div role="status">
      <Card>
        <Row icon="file" name="Outline" detail={job.draft ? count(sections.length, "section") : planning}>
          <RowStatus>{job.draft ? "Done" : (waiting ?? "Writing")}</RowStatus>
        </Row>
        {sections.map((section, index) => {
          const { detail, status } = describe(section, index);
          return (
            <Row key={index} icon="file" name={section.heading} detail={detail}>
              <RowStatus>{status}</RowStatus>
            </Row>
          );
        })}
      </Card>
    </div>
  );
}

export function RevisingNote({ job, providerLabel }: { job: Job; providerLabel: string }) {
  const seconds = useSecondsUntil(job.waitUntil);
  return (
    <p role="status" className="mt-3.5 text-small text-muted">
      {seconds
        ? `${providerLabel} asked Kendall to slow down. Trying again in ${count(seconds, "second")}.`
        : "Making your change. You can leave this screen."}
    </p>
  );
}

export function DraftArticle({ draft }: { draft: Draft }) {
  return (
    <article className="rounded-card border border-line bg-white px-[clamp(18px,5vw,64px)] py-8 leading-[1.65] wrap-anywhere">
      <h3 className="text-[23px] leading-tight font-bold">{draft.title}</h3>
      {draft.sections
        .filter((section) => section.text)
        .map((section, index) => (
          <section key={index} className={index ? "mt-4" : "mt-2.5"}>
            <h4 className="mb-1.5 text-section">{section.heading}</h4>
            <p className="whitespace-pre-line">{section.text}</p>
          </section>
        ))}
    </article>
  );
}

interface PromptFormProps {
  id: string;
  label: string;
  placeholder: string;
  action: string;
  defaultValue?: string;
  disabled: boolean;
  onSubmit: (value: string) => void;
}

export function PromptForm({ action, disabled, onSubmit, ...field }: PromptFormProps) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("prompt")).trim();
    if (value && !disabled) onSubmit(value);
  }

  return (
    <form onSubmit={submit} className="mt-5">
      <TextField
        {...field}
        name="prompt"
        action={
          <Button type="submit" variant="primary" disabled={disabled}>
            {action}
          </Button>
        }
      />
    </form>
  );
}

function describeTime(date: Date): string {
  const day = describeDay(date);
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day[0].toUpperCase()}${day.slice(1)} at ${time}`;
}

interface VersionsDialogProps {
  versions: SavedDraft[];
  onBringBack: (version: SavedDraft) => void;
  onClose: () => void;
}

export function VersionsDialog({ versions, onBringBack, onClose }: VersionsDialogProps) {
  return (
    <Dialog title="Earlier versions" detail="Bringing one back keeps the current one too." onClose={onClose}>
      <div className="max-h-[45vh] overflow-y-auto">
        <Card>
          {versions.map((version) => (
            <Row key={version.id} name={describeTime(version.savedAt)} detail={version.title}>
              <Button
                aria-label={`Bring back the version from ${describeTime(version.savedAt)}`}
                onClick={() => onBringBack(version)}
              >
                Bring back
              </Button>
            </Row>
          ))}
        </Card>
      </div>
    </Dialog>
  );
}
