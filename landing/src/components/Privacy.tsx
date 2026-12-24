import { useState } from "react";

const MODES = [
  {
    label: "Bring your own API key",
    facts: [
      "Works with a key from your own account.",
      "File names and short excerpts go to your AI provider. Drafts send longer ones.",
      "Fast, even on an older Mac.",
    ],
  },
  {
    label: "Run it locally",
    facts: [
      "Needs Ollama and a downloaded model.",
      "File text is not sent to an AI service.",
      "Slower, and depends on your Mac's memory.",
    ],
  },
];

export function Privacy() {
  const [mode, setMode] = useState(MODES[0]);
  const isLocal = mode === MODES[1];
  const remoteOpacity = isLocal ? "opacity-18" : "";

  return (
    <section id="privacy" className="mt-30 bg-deep py-23 text-page">
      <div className="mx-auto max-w-page px-gutter">
        <h2 className="font-display text-title text-balance">You decide who reads your files</h2>
        <p className="mt-3.5 max-w-[560px] text-[19px] text-[#dcc8b7]">
          Your files, search index and chats are stored on your Mac either way. What changes is where the AI runs.
        </p>
        <div
          role="group"
          aria-label="Where the AI runs"
          className="mt-7 mb-3 inline-flex flex-wrap gap-1.5 rounded-2xl bg-[#46301f] p-1.5"
        >
          {MODES.map((item) => (
            <button
              key={item.label}
              type="button"
              aria-pressed={item === mode}
              onClick={() => setMode(item)}
              className="min-h-11.5 rounded-xl px-4.5 text-base/[1.55] font-semibold aria-pressed:bg-page aria-pressed:text-ink"
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[170px_1fr_170px] items-center gap-5 py-8.5 text-center font-bold max-md:grid-cols-[104px_1fr_104px] max-md:gap-2 max-md:text-[15px]">
          <div>
            <div
              className={`mx-auto mb-3.5 grid h-23 w-35 place-items-center rounded-xl border-7 border-b-15 bg-[#46301f] max-md:h-16.5 max-md:w-23 ${
                isLocal ? "border-wood-light" : "border-[#7d5b45]"
              }`}
            >
              <img src="icon.svg" alt="" className="size-11.5" />
            </div>
            Your Mac
          </div>
          <div
            className={`relative h-1 bg-[repeating-linear-gradient(90deg,#7d5b45_0_12px,transparent_12px_22px)] transition-opacity duration-400 ${remoteOpacity}`}
          >
            <span
              className={`absolute -top-[19px] left-0 animate-slip rounded-[5px] bg-page px-3 py-1.5 text-[15px]/7 text-ink motion-reduce:left-[calc(50%-40px)] ${
                isLocal ? "opacity-0" : ""
              }`}
            >
              excerpt
            </span>
          </div>
          <div className={`transition-opacity duration-400 ${remoteOpacity}`}>
            <svg viewBox="0 0 120 80" aria-hidden="true" className="mx-auto mb-2.5 w-33 fill-wood-light max-md:w-23">
              <path d="M32 68a22 22 0 0 1-2-44 30 30 0 0 1 57-4 24 24 0 0 1 3 48z" />
            </svg>
            Your AI provider
          </div>
        </div>

        <ul aria-live="polite" className="grid grid-cols-3 gap-6 max-md:grid-cols-1 max-md:gap-4">
          {mode.facts.map((fact) => (
            <li key={fact} className="border-t-2 border-[#7d5b45] pt-3.5">
              {fact}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
