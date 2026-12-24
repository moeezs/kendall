import { useEffect, useState } from "react";
import { join } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { exists, mkdir } from "@tauri-apps/plugin-fs";
import { Button, Card, Row } from "../../components/ui";
import { describeFileError } from "../../lib/errors";
import { allowKendallHome } from "../../lib/native";
import { describePath, ensureKendallDirs, getKendallHome, kendallPath } from "../../lib/paths";
import { setSetting } from "../../services/settings";
import { Step } from "./step";

const FOLDERS = ["Finance", "School", "Work", "Research", "Misc"];

export function ChooseFolders({ onDone }: { onDone: () => Promise<void> }) {
  const [home, setHome] = useState("");
  const [shownHome, setShownHome] = useState("");
  const [ticked, setTicked] = useState(FOLDERS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const report = (err: unknown) => setError(`Kendall couldn't use that folder. ${describeFileError(err)}`);

  async function show(path: string) {
    setHome(path);
    setShownHome(await describePath(path));
  }

  useEffect(() => {
    getKendallHome().then(show).catch(report);
  }, []);

  async function change() {
    setError(undefined);
    try {
      const picked = await open({ directory: true, title: "Choose where to keep the Kendall folder" });
      if (!picked) return;
      const isKendall = picked.split("/").pop()?.toLowerCase() === "kendall";
      await show(isKendall ? picked : await join(picked, "kendall"));
    } catch (err) {
      report(err);
    }
  }

  async function makeFolders() {
    setBusy(true);
    setError(undefined);
    try {
      await allowKendallHome(home);
      await setSetting("kendall_home", home);
      await ensureKendallDirs();
      for (const folder of ticked) {
        const path = await kendallPath(folder);
        if (!(await exists(path))) await mkdir(path);
      }
      await onDone();
    } catch (err) {
      report(err);
      setBusy(false);
    }
  }

  return (
    <Step
      number={1}
      title="Choose your folders"
      detail="Kendall makes these in one place and files things into them."
      footer={
        <Button variant="primary" className="ml-auto" disabled={busy || !home} onClick={makeFolders}>
          Continue
        </Button>
      }
    >
      <Card>
        <Row name="Kendall folder" detail={shownHome}>
          <Button onClick={change} disabled={busy} aria-label="Change the Kendall folder">
            Change
          </Button>
        </Row>
      </Card>
      <fieldset className="mt-6">
        <legend className="mb-2.5 text-section">Start with</legend>
        <div className="flex flex-wrap gap-2">
          {FOLDERS.map((folder) => (
            <label
              key={folder}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line-control px-4 font-semibold"
            >
              <input
                type="checkbox"
                className="size-4.5 accent-accent"
                checked={ticked.includes(folder)}
                onChange={(event) =>
                  setTicked(event.target.checked ? [...ticked, folder] : ticked.filter((name) => name !== folder))
                }
              />
              {folder}
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-4 text-small text-danger">
          {error}
        </p>
      )}
    </Step>
  );
}
