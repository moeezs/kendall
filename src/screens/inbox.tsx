import { useEffect, useState, type ReactNode } from "react";
import { DropArea } from "../components/drop-area";
import { Banner, Button, Card, EmptyState, PageHeader, Row, RowStatus, Section } from "../components/ui";
import type { DumpFile, Filing } from "../hooks/useFiling";
import type { Provider } from "../services/llm";
import { ChoiceRow, FailedRow, FiledRow } from "./inbox/file-rows";

interface InboxProps {
  filing: Filing;
  provider?: Provider;
  onOpenSettings: () => void;
}

/** A section that is left out when it has no rows. */
function FileList({
  title,
  files,
  children,
}: {
  title: string;
  files: DumpFile[];
  children: (file: DumpFile) => ReactNode;
}) {
  if (files.length === 0) return null;
  return (
    // The empty action gives the taller header the mocks use for these lists.
    <Section title={title} action={<span />}>
      <Card>{files.map(children)}</Card>
    </Section>
  );
}

export function Inbox({ filing, provider, onOpenSettings }: InboxProps) {
  const { problem, needsChoice, filedToday } = filing;
  const [, setMinute] = useState(0);

  // Keeps "filed 2 minutes ago" current.
  useEffect(() => {
    const timer = setInterval(() => setMinute((minute) => minute + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      <PageHeader title="Inbox" detail="New files are read, then moved to one of your folders." />
      {!provider && (
        <Banner
          title="Kendall can't file anything yet"
          detail="Add a Groq key or choose a local model. New files wait in Dump until then."
        >
          <Button variant="primary" onClick={onOpenSettings}>
            Set up AI
          </Button>
        </Banner>
      )}
      {problem && (
        <Banner title={problem.title} detail={problem.detail}>
          {problem.canRetry && <Button onClick={() => filing.retry()}>Try now</Button>}
        </Banner>
      )}
      <DropArea onFiles={filing.addFiles} />
      {needsChoice.length > 0 && (
        <Section title="Needs your choice">
          <Card>
            {needsChoice.map((file) => (
              <ChoiceRow key={file.path} file={file} filing={filing} />
            ))}
          </Card>
        </Section>
      )}
      <FileList title="In progress" files={filing.inProgress}>
        {(file) => (
          <Row key={file.path} icon="file" name={file.name} detail={file.detail}>
            <span role="status">
              <RowStatus>{file.status}</RowStatus>
            </span>
          </Row>
        )}
      </FileList>
      <FileList title="Waiting in Dump" files={filing.waiting}>
        {(file) => (
          <Row key={file.path} icon="file" name={file.name} detail={file.detail}>
            <RowStatus>Waiting</RowStatus>
          </Row>
        )}
      </FileList>
      <FileList title="Couldn't file" files={filing.failed}>
        {(file) => <FailedRow key={file.path} file={file} filing={filing} />}
      </FileList>
      <Section
        title="Filed today"
        action={
          filedToday.some((move) => !move.undone) ? (
            <Button variant="quiet" onClick={filing.undoAll}>
              Undo all
            </Button>
          ) : (
            <span />
          )
        }
      >
        {filedToday.length > 0 ? (
          <Card>
            {filedToday.map((move) => (
              <FiledRow key={move.id} move={move} filing={filing} />
            ))}
          </Card>
        ) : (
          <EmptyState
            icon="inbox"
            title="Nothing filed yet"
            detail="Add a file above, or save one to your Dump folder. It will show up here."
          />
        )}
      </Section>
    </>
  );
}
