import { useEffect, useRef, type ReactNode } from "react";
import { REPO_URL } from "../useRelease";

function Art({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden="true" className="flex h-40 items-center justify-center gap-1.5 rounded-xl bg-tan leading-tight">
      {children}
    </div>
  );
}

function DragArt() {
  return (
    <Art>
      <figure className="grid w-18 justify-items-center gap-2">
        <img src="icon.svg" alt="" className="size-15 -rotate-6 drop-shadow-[0_8px_8px_#5b3e2b55]" />
        <figcaption className="text-[13px] font-semibold">Kendall</figcaption>
      </figure>
      <svg viewBox="0 0 40 24" className="mb-6 w-6 fill-none stroke-accent stroke-3 [stroke-linecap:round]">
        <path d="M3 12h32M27 4l9 8-9 8" />
      </svg>
      <figure className="grid w-18 justify-items-center gap-2">
        <div className="relative h-15 w-18">
          <div className="absolute top-0 left-0 h-5 w-8 rounded-t-md bg-wood-dark" />
          <div className="absolute inset-x-0 top-2.5 bottom-0 rounded-md rounded-tl-none bg-wood-dark" />
          <div className="absolute inset-x-0 top-5 bottom-0 rounded-md bg-wood-light shadow-[0_8px_10px_#5b3e2b44]" />
        </div>
        <figcaption className="text-[13px] font-semibold">Applications</figcaption>
      </figure>
    </Art>
  );
}

function WarningArt() {
  return (
    <Art>
      <div className="grid w-46 justify-items-center gap-2 rounded-xl bg-white p-3 shadow-[0_10px_20px_#5b3e2b33]">
        <b className="text-[13px]">“Kendall” Not Opened</b>
        <span className="h-1.5 w-full rounded bg-tan" />
        <span className="h-1.5 w-2/3 rounded bg-tan" />
        <span className="mt-1 w-full rounded-lg bg-accent py-1.5 text-center text-[13px] font-bold text-white ring-3 ring-[#d8a47f]">
          Done
        </span>
        <span className="w-full rounded-lg bg-panel py-1.5 text-center text-[13px]">Move to Trash</span>
      </div>
    </Art>
  );
}

function SettingsArt() {
  return (
    <Art>
      <div className="grid w-46 gap-2.5 rounded-xl bg-white p-3 shadow-[0_10px_20px_#5b3e2b33]">
        <b className="text-[13px]">Privacy & Security</b>
        <span className="h-1.5 w-3/4 rounded bg-tan" />
        <div className="grid justify-items-end gap-2 rounded-lg bg-panel p-2.5">
          <span className="justify-self-start text-xs">“Kendall” was blocked</span>
          <span className="rounded-lg bg-accent px-3 py-1.5 text-[13px] font-bold text-white ring-3 ring-[#d8a47f]">
            Open Anyway
          </span>
        </div>
      </div>
    </Art>
  );
}

const STEPS = [
  { title: "Drag it in", text: "Open the downloaded file and drag Kendall into Applications.", art: <DragArt /> },
  {
    title: "Open it once",
    text: "Open Kendall from Applications. macOS says it can't check it, because it isn't registered with Apple. Click Done.",
    art: <WarningArt />,
  },
  {
    title: "Let it through",
    text: "Go to System Settings, Privacy & Security, scroll down and click Open Anyway, then confirm with your Mac password.",
    art: <SettingsArt />,
  },
];

type InstallStepsProps = { downloadUrl?: string; onClose: () => void };

export function InstallSteps({ downloadUrl, onClose }: InstallStepsProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => dialog.current!.showModal(), []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="install-title"
      onClose={onClose}
      // The content fills the dialog, so only a click on the backdrop targets the dialog itself.
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
      className="m-auto max-h-[calc(100dvh-24px)] w-[min(920px,100%-24px)] overflow-y-auto overscroll-contain rounded-3xl bg-page text-ink shadow-[0_30px_60px_#0006] transition-[opacity,translate] duration-300 ease-soft backdrop:bg-deep/70 starting:translate-y-4 starting:opacity-0"
    >
      <div className="p-8 max-md:p-4">
        <form method="dialog" className="sticky top-3 z-1 float-right">
          <button
            aria-label="Close"
            className="grid size-11 place-items-center rounded-full bg-panel text-[28px]/none shadow-sm hover:bg-tan"
          >
            ×
          </button>
        </form>
        <h2
          id="install-title"
          className="pr-14 font-display text-[clamp(28px,4vw,40px)]/[1.1] font-extrabold tracking-[-0.02em] text-balance"
        >
          Three steps and you're in
        </h2>
        {downloadUrl && (
          <p className="mt-2 text-mute">
            Kendall is downloading.{" "}
            <span className="inline-block">
              Download didn't start?{" "}
              <a href={downloadUrl} className="font-bold text-accent underline">
                Try again
              </a>
            </span>
          </p>
        )}

        <ol className="clear-both grid grid-cols-3 gap-3 pt-6 max-md:grid-cols-1 max-md:pt-4">
          {STEPS.map(({ title, text, art }, index) => (
            <li key={title} className="rounded-2xl bg-panel p-2.5 pb-4">
              {art}
              <h3 className="mt-4 flex items-center gap-2.5 px-1.5 font-display text-xl font-bold">
                <span className="grid size-8 flex-none place-items-center rounded-full bg-accent text-base text-white">
                  {index + 1}
                </span>
                {title}
              </h3>
              <p className="mt-2 px-1.5 text-base/[1.5] text-mute">{text}</p>
            </li>
          ))}
        </ol>

        <p className="mt-5 text-base/[1.5] text-pretty">
          You do this once for each version. The Open Anyway button stays for about an hour after step 2.
        </p>
        <p className="text-base/[1.5] text-mute">
          Kendall is open source, so you can{" "}
          <a href={REPO_URL} className="underline">
            read what it does
          </a>
          .
        </p>
      </div>
    </dialog>
  );
}
