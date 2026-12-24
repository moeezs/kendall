import { useEffect, useRef, useState } from "react";
import { prefersLessMotion, typeText, wait } from "../motion";
import { useOnScreen } from "../useOnScreen";
import { TypedText } from "./TypedText";

const SOURCES = ["attention-survey.pdf", "transformer-notes.md", "reading-list.docx"];

const PARTS = [
  {
    Tag: "h3",
    text: "How attention changed sequence modelling",
    source: "reading-list.docx",
    msPerLetter: 24,
    className: "mb-3.5 font-display text-[27px]/[1.12] font-bold",
  },
  {
    Tag: "p",
    text: "Before attention, most models read text one step at a time and squeezed everything into a fixed-size state.",
    source: "attention-survey.pdf",
    msPerLetter: 13,
    className: "text-[#49372c]",
  },
  {
    Tag: "h4",
    text: "What attention does differently",
    source: "transformer-notes.md",
    msPerLetter: 24,
    className: "mt-5 mb-1.5 text-[19px] font-bold",
  },
  {
    Tag: "p",
    text: "Each word can look directly at every other word, and weigh how much each one matters.",
    source: "transformer-notes.md",
    msPerLetter: 13,
    className: "text-[#49372c]",
  },
] as const;

export function DraftDemo() {
  const page = useRef<HTMLDivElement>(null);
  const isOnScreen = useOnScreen(page, 0.25);
  const [hasStarted, setHasStarted] = useState(prefersLessMotion);
  const [partIndex, setPartIndex] = useState(prefersLessMotion ? PARTS.length : 0);
  const [length, setLength] = useState(0);
  const sourceInUse = length > 0 ? PARTS[partIndex]?.source : undefined;

  async function writeDraft(signal: AbortSignal) {
    await wait(600, signal);
    for (const [index, part] of PARTS.entries()) {
      setPartIndex(index);
      await typeText(part.text, part.msPerLetter, setLength, signal);
      await wait(200, signal);
    }
    setPartIndex(PARTS.length);
  }

  useEffect(() => {
    if (isOnScreen) setHasStarted(true);
  }, [isOnScreen]);

  useEffect(() => {
    if (!hasStarted || prefersLessMotion) return;
    const controller = new AbortController();
    writeDraft(controller.signal);
    return () => controller.abort();
  }, [hasStarted]);

  function typedLength(index: number) {
    if (index === partIndex) return length;
    return index < partIndex ? Infinity : 0;
  }

  return (
    <section className="mx-auto grid max-w-page grid-cols-[200px_minmax(0,1.15fr)_minmax(0,1fr)] items-center gap-10 px-gutter pt-28 max-lg:grid-cols-1 max-lg:gap-7">
      <div aria-hidden="true" className="grid gap-3.5 max-lg:grid-cols-3">
        {SOURCES.map((source) => (
          <div
            key={source}
            className={`rounded-[10px] border border-line p-3.5 text-[15px] font-semibold [transition:translate_0.6s_var(--ease-soft),rotate_0.6s_var(--ease-soft),opacity_0.4s] even:ml-3.5 max-lg:wrap-anywhere max-lg:even:ml-0 ${
              hasStarted ? "" : "-translate-x-15 -rotate-6 opacity-0"
            } ${source === sourceInUse ? "bg-accent text-white" : "bg-panel"}`}
          >
            {source}
          </div>
        ))}
      </div>

      <div
        ref={page}
        className="min-h-100 rounded-md border border-line bg-white p-9 shadow-[0_26px_50px_-26px_#5b3e2b88] max-md:p-6"
      >
        {PARTS.map(({ Tag, text, className }, index) => (
          <Tag key={text} className={className}>
            <TypedText text={text} length={typedLength(index)} />
            <span className="invisible">{text.slice(typedLength(index))}</span>
          </Tag>
        ))}
      </div>

      <div className="max-lg:-order-1">
        <h2 className="font-display text-title text-balance">Hand over the pile, get a first draft</h2>
        <p className="mt-3.5 max-w-[560px] text-[19px] text-mute">
          Choose the files and say what you need. Ask for changes until it reads right, then export to PDF or Word.
        </p>
      </div>
    </section>
  );
}
