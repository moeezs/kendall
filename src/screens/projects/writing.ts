import { useSyncExternalStore } from "react";
import { describeError } from "../../lib/errors";
import { reviseDocument, writeDocument, type Control } from "../../services/documents";
import { addDraft, getSources, updateDraft, type Project, type SavedDraft } from "../../services/projects";

/** Writing kept outside React, so it carries on when the screen is left. */
export interface Job {
  kind: "write" | "revise";
  running: boolean;
  stopping?: boolean;
  draft?: SavedDraft;
  /** What was asked for, to fill the box again if planning fails. */
  request?: string;
  waitUntil?: number;
  problem?: { title: string; detail: string };
  controller: AbortController;
}

let jobs: ReadonlyMap<string, Job> = new Map();
const listeners = new Set<() => void>();

function setJobs(next: Map<string, Job>) {
  jobs = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getJobs = () => jobs;
export const useJobs = () => useSyncExternalStore(subscribe, getJobs);

export function stopWriting(projectId: string) {
  const job = jobs.get(projectId);
  if (!job?.running) return;
  job.controller.abort();
  setJobs(new Map(jobs).set(projectId, { ...job, stopping: true }));
}

/** Stops the job and forgets it, so nothing more is saved. */
export function discardJob(projectId: string) {
  jobs.get(projectId)?.controller.abort();
  const next = new Map(jobs);
  next.delete(projectId);
  setJobs(next);
}

interface Running {
  control: Control;
  isCurrent: () => boolean;
  update: (patch: Partial<Job>) => void;
}

async function run(
  projectId: string,
  start: Pick<Job, "kind" | "draft" | "request">,
  work: (running: Running) => Promise<void>,
) {
  if (jobs.get(projectId)?.running) return;
  const controller = new AbortController();
  const isCurrent = () => jobs.get(projectId)?.controller === controller;
  const update = (patch: Partial<Job>) => {
    if (isCurrent()) setJobs(new Map(jobs).set(projectId, { ...jobs.get(projectId)!, ...patch }));
  };
  setJobs(new Map(jobs).set(projectId, { ...start, running: true, controller }));

  const control = {
    signal: controller.signal,
    onWait: (ms?: number) => update({ waitUntil: ms === undefined ? undefined : Date.now() + ms }),
  };
  try {
    await work({ control, isCurrent, update });
  } catch (err) {
    if (!controller.signal.aborted) update({ problem: describeProblem(jobs.get(projectId)!, describeError(err)) });
  }
  update({ running: false, stopping: false, waitUntil: undefined });
}

function describeProblem({ kind, draft }: Job, reason: string) {
  if (kind === "revise") return { title: "Your draft wasn't changed", detail: reason };
  const next = draft?.sections.find((section) => !section.text);
  if (!next) return { title: "Kendall couldn't write this", detail: reason };
  return { title: "Writing stopped", detail: `“${next.heading}” couldn't be written. ${reason}` };
}

async function saved<T>(saving: Promise<T>): Promise<T> {
  try {
    return await saving;
  } catch (err) {
    console.error("Failed to save the draft:", err);
    throw new Error("The draft couldn't be saved. Try again.");
  }
}

/** Starts from a request, or carries on with an unfinished draft. */
export function write(project: Project, from: string | SavedDraft) {
  const draft = typeof from === "string" ? undefined : from;
  const request = typeof from === "string" ? from : undefined;
  return run(project.id, { kind: "write", draft, request }, async ({ control, isCurrent, update }) => {
    let id = draft?.id;
    const files = await getSources(project.id);
    for await (const written of writeDocument(from, project.name, files, control)) {
      if (!isCurrent()) return;
      if (id) await saved(updateDraft(id, written));
      else id = await saved(addDraft(project.id, written));
      update({ draft: { title: written.title, sections: written.sections, id, savedAt: new Date() } });
    }
  });
}

export function revise(project: Project, draft: SavedDraft, instructions: string) {
  return run(project.id, { kind: "revise", draft }, async ({ control, isCurrent, update }) => {
    const files = await getSources(project.id);
    const revised = await reviseDocument(draft, instructions, project.name, files, control);
    if (!isCurrent()) return;
    const id = await saved(addDraft(project.id, revised));
    update({ draft: { ...revised, id, savedAt: new Date() } });
  });
}
