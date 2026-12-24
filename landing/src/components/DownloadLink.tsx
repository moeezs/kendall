import type { MouseEvent } from "react";
import type { Release } from "../useRelease";

export const buttonStyle =
  "inline-flex min-h-13.5 items-center rounded-[14px] px-6.5 font-bold transition-[translate,box-shadow] duration-150 hover:translate-y-0.5 hover:shadow-[0_3px_0_#a48b76] active:translate-y-[5px] active:shadow-none";

export type DownloadProps = { release: Release; onDownload: () => void };

export function DownloadLink({ release, onDownload }: DownloadProps) {
  function click(event: MouseEvent<HTMLAnchorElement>) {
    const isModified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (isModified || !release.url.endsWith(".dmg")) return;
    // Safari doesn't focus a clicked link, and closing the dialog should return here.
    event.currentTarget.focus();
    onDownload();
  }

  return (
    <a href={release.url} onClick={click} className={`${buttonStyle} bg-page text-ink shadow-[0_5px_0_#c9b19c]`}>
      {release.label}
    </a>
  );
}
