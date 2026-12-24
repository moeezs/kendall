import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { describeFileError } from "../lib/errors";
import { getDumpPath } from "../lib/paths";
import { Button } from "./ui";

/** Accepts dragged and chosen files. Used by the inbox and the last step of the first run. */
export function DropArea({ onFiles }: { onFiles: (paths: string[]) => void }) {
  const area = useRef<HTMLDivElement>(null);
  const [isOver, setIsOver] = useState(false);
  const [error, setError] = useState("");
  const latestOnFiles = useRef(onFiles);
  latestOnFiles.current = onFiles;

  function report(title: string, err: unknown) {
    console.error(title, err);
    setError(`${title}. ${describeFileError(err)}`);
  }

  useEffect(() => {
    let cancelled = false;
    let stopListening: (() => void) | undefined;

    // On macOS the position is in the page's own pixels, whatever its type says.
    function isInside({ x, y }: { x: number; y: number }) {
      const box = area.current!.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    }

    getCurrentWebview()
      .onDragDropEvent(({ payload }) => {
        if (payload.type === "leave") return setIsOver(false);
        const inside = isInside(payload.position);
        setIsOver(inside && payload.type !== "drop");
        if (inside && payload.type === "drop" && payload.paths.length > 0) latestOnFiles.current(payload.paths);
      })
      .then((unlisten) => (cancelled ? unlisten() : (stopListening = unlisten)))
      .catch((err) => report("Dragging files in doesn't work, so use Choose files", err));

    return () => {
      cancelled = true;
      stopListening?.();
    };
  }, []);

  async function chooseFiles() {
    setError("");
    try {
      const paths = await open({ multiple: true });
      if (paths) onFiles(paths);
    } catch (err) {
      report("Kendall couldn't open the file picker", err);
    }
  }

  async function openDump() {
    setError("");
    try {
      await revealItemInDir(await getDumpPath());
    } catch (err) {
      report("Kendall couldn't open the Dump folder", err);
    }
  }

  return (
    <div
      ref={area}
      className={`flex flex-col items-center gap-1.5 rounded-drop border-2 border-dashed px-5 py-8.5 text-center ${
        isOver ? "border-accent bg-selected" : "border-line-input bg-white"
      }`}
    >
      <svg
        width="92"
        height="76"
        viewBox="0 0 92 76"
        aria-hidden="true"
        strokeWidth="2.4"
        strokeLinejoin="round"
        strokeLinecap="round"
        className="fill-none stroke-accent"
      >
        <path d="M14 22l20-5 9 36-20 5z" className="fill-white" />
        <path d="M78 22l-20-5-9 36 20 5z" className="fill-white" />
        <path d="M31 6h22l9 9v41H31z" className="fill-white" />
        <path d="M53 6v9h9" />
        <path d="M46.5 24v20M38.5 37l8 8 8-8" />
      </svg>
      <div role="status" className="mt-2 text-[22px] font-bold">
        {isOver ? "Let go to add these files" : "Drag files here"}
      </div>
      <div className="text-muted">
        {isOver ? "Kendall will read them and pick a folder" : "PDF, Word, text, Markdown, PNG or JPEG"}
      </div>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button variant="primary" onClick={chooseFiles}>
          Choose files
        </Button>
        <Button onClick={openDump}>Open Dump folder</Button>
      </div>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
