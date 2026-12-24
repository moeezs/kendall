import { useState } from "react";
import type { DumpFile, Filing } from "../../hooks/useFiling";
import { Button, FolderLabel, Row, Select } from "../../components/ui";
import { describeAge } from "../../lib/dates";
import type { Move } from "../../services/moves";

function FolderSelect({ file, filing, autoFocus }: { file: DumpFile; filing: Filing; autoFocus?: boolean }) {
  return (
    <Select
      aria-label={`Folder for ${file.name}`}
      autoFocus={autoFocus}
      value=""
      onChange={(event) => filing.fileInto(file.path, event.target.value)}
    >
      <option value="" disabled>
        Choose a folder
      </option>
      {[...new Set([...filing.folders, "Misc"])].map((folder) => (
        <option key={folder}>{folder}</option>
      ))}
    </Select>
  );
}

export function ChoiceRow({ file, filing }: { file: DumpFile; filing: Filing }) {
  return (
    <Row icon="file" name={file.name} detail={file.detail}>
      <FolderSelect file={file} filing={filing} />
    </Row>
  );
}

export function FailedRow({ file, filing }: { file: DumpFile; filing: Filing }) {
  const [isChoosing, setIsChoosing] = useState(false);
  return (
    <Row icon="file" name={file.name} detail={file.detail}>
      {file.canRetry && (
        <Button aria-label={`Try ${file.name} again`} onClick={() => filing.retry(file.path)}>
          Try again
        </Button>
      )}
      {!file.isFolder &&
        (isChoosing ? (
          <FolderSelect file={file} filing={filing} autoFocus />
        ) : (
          <Button aria-label={`Choose a folder for ${file.name}`} onClick={() => setIsChoosing(true)}>
            Choose a folder
          </Button>
        ))}
    </Row>
  );
}

function describeMove({ kind, undone, createdAt }: Move): string {
  const what = undone ? "back in Dump" : `filed ${describeAge(createdAt)}`;
  return kind ? `${kind}, ${what}` : what.charAt(0).toUpperCase() + what.slice(1);
}

export function FiledRow({ move, filing }: { move: Move; filing: Filing }) {
  const label = move.undone ? "Redo" : "Undo";
  return (
    <Row icon="file" name={move.name} detail={describeMove(move)}>
      <FolderLabel name={move.folder} />
      <Button
        aria-label={`${label} ${move.name}`}
        className="w-19.5"
        onClick={() => (move.undone ? filing.redo(move) : filing.undo(move))}
      >
        {label}
      </Button>
    </Row>
  );
}
