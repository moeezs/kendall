import { openPath } from "@tauri-apps/plugin-opener";
import { useState } from "react";
import { IconTile } from "../../components/icon";
import { Button } from "../../components/ui";
import type { Source } from "../../services/answers";
import { folderOf } from "../../services/files";

/** Only **bold** is formatted. React escapes everything else. */
function withBold(text: string) {
  return text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
}

export function Answer({ text, sources, home }: { text: string; sources: Source[]; home: string }) {
  return (
    <>
      <div className="max-w-170 space-y-2.5 text-[17px] leading-[1.6] wrap-anywhere">
        {text.split(/\n\s*\n/).map((paragraph, i) => (
          <p key={i} className="whitespace-pre-wrap">
            {withBold(paragraph)}
          </p>
        ))}
      </div>
      {sources.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-section">Where this came from</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3.5">
            {sources.map((source, i) => (
              <SourceCard key={i} source={source} home={home} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function SourceCard({ source, home }: { source: Source; home: string }) {
  const { path, filename, page, quote } = source;
  const [failed, setFailed] = useState(false);

  async function open() {
    setFailed(false);
    try {
      await openPath(path);
    } catch (err) {
      console.error("Failed to open the file:", err);
      setFailed(true);
    }
  }

  return (
    <div className="rounded-card border border-line bg-white p-4">
      <div className="flex items-center gap-3">
        <IconTile name="file" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold wrap-anywhere">{filename}</div>
          <div className="text-small text-muted">
            {folderOf(path, home)}
            {page && `, page ${page}`}
          </div>
        </div>
        <Button aria-label={`Open ${filename}`} onClick={open}>
          Open
        </Button>
      </div>
      {failed && (
        <p role="status" className="mt-3 text-small text-danger">
          Kendall couldn't open this file. It may have been moved or deleted. Look for it in Files.
        </p>
      )}
      {quote && <p className="mt-3.5 rounded-[9px] bg-panel px-3.5 py-3 wrap-anywhere">{quote}</p>}
    </div>
  );
}
