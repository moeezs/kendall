import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Button, Card, Row, Section, Select } from "../../components/ui";
import type { Filing } from "../../hooks/useFiling";
import { describeError } from "../../lib/errors";
import { describePath, getKendallHome } from "../../lib/paths";
import { getSetting } from "../../services/settings";
import { moveFolder } from "./move-folder";

export function FilingSettings({ filing }: { filing: Filing }) {
  const [folder, setFolder] = useState("");
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string>();
  const paused = filing.status === "paused";

  const showFolder = async () => setFolder(await describePath(await getKendallHome()));
  const report = (err: unknown) => setError(describeError(err));

  useEffect(() => {
    showFolder().catch(report);
  }, []);

  async function move() {
    setError(undefined);
    try {
      const parent = await open({ directory: true, title: "Choose where to put the Kendall folder" });
      if (!parent) return;
      setMoving(true);
      const wasPaused = (await getSetting("filing.paused")) === "true";
      if (!wasPaused) await filing.setPaused(true);
      try {
        await moveFolder(parent);
      } finally {
        if (!wasPaused) await filing.setPaused(false);
        await filing.refreshFolders();
        await showFolder();
      }
    } catch (err) {
      report(err);
    } finally {
      setMoving(false);
    }
  }

  return (
    <Section title="Filing">
      <Card>
        <Row name="Kendall folder" detail={folder}>
          <Button onClick={move} disabled={moving} aria-label="Move the Kendall folder">
            {moving ? "Moving" : "Move"}
          </Button>
        </Row>
        <Row name="Ask before moving files" detail="Otherwise Kendall asks only when it is unsure">
          <Select
            aria-label="Ask before moving files"
            value={filing.askBefore}
            onChange={(event) => filing.setAskBefore(event.target.value as Filing["askBefore"]).catch(report)}
          >
            <option value="unsure">When unsure</option>
            <option value="always">Always</option>
          </Select>
        </Row>
        <Row name="Pause filing" detail="New files wait in Dump">
          <Button
            onClick={() => filing.setPaused(!paused).catch(report)}
            disabled={moving}
            aria-label={paused ? "Resume filing" : "Pause filing"}
          >
            {paused ? "Resume" : "Pause"}
          </Button>
        </Row>
      </Card>
      {error && (
        <p role="alert" className="mt-2 text-small text-danger">
          {error}
        </p>
      )}
    </Section>
  );
}
