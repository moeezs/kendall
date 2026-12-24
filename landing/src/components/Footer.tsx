import { REPO_URL } from "../useRelease";
import { SleepingCabinet } from "./Cabinet";
import { DownloadLink, type DownloadProps } from "./DownloadLink";

const LINKS = [
  { label: "Source code", url: REPO_URL },
  { label: "Releases", url: `${REPO_URL}/releases` },
  { label: "Report a problem", url: `${REPO_URL}/issues` },
];

export function Footer({ release, onDownload }: DownloadProps) {
  return (
    <footer className="overflow-hidden bg-wood-dark text-white">
      <div className="mx-auto flex max-w-page items-end justify-between gap-10 px-gutter pt-20 max-md:flex-col max-md:items-start">
        <div className="pb-19 max-md:pb-17.5">
          <h2 className="font-display text-title text-balance">Your Downloads folder called</h2>
          <p className="mt-2.5 mb-6 text-xl/[1.55]">It would like some help.</p>
          <DownloadLink release={release} onDownload={onDownload} />
        </div>
        <SleepingCabinet />
      </div>
      <div className="relative bg-deep">
        <div className="mx-auto flex max-w-page flex-wrap items-center gap-x-6.5 gap-y-1 px-gutter py-4.5 text-base/[1.55]">
          <span className="mr-auto">Kendall</span>
          {LINKS.map(({ label, url }) => (
            <a key={label} href={url} className="inline-flex min-h-11 items-center underline">
              {label}
            </a>
          ))}
        </div>
      </div>
    </footer>
  );
}
