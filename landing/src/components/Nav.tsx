import { REPO_URL } from "../useRelease";

const LINK = "min-h-11 items-center underline-offset-5 hover:underline";

export function Nav() {
  return (
    <nav
      aria-label="Main"
      className="relative z-9 mx-auto flex max-w-page items-center gap-x-7 gap-y-1.5 px-gutter pt-5 text-[17px]"
    >
      <a href="#top" className={`${LINK} mr-auto inline-flex gap-[11px] font-display text-[25px] font-extrabold`}>
        <img src="icon.svg" alt="" className="size-9.5" />
        Kendall
      </a>
      <a href="#ask" className={`${LINK} inline-flex max-md:hidden`}>What it does</a>
      <a href="#privacy" className={`${LINK} inline-flex max-md:hidden`}>Privacy</a>
      <a href={REPO_URL} className={`${LINK} inline-flex`}>GitHub</a>
    </nav>
  );
}
