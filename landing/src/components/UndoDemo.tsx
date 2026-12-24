import { useState } from "react";
import { buttonStyle } from "./DownloadLink";

export function UndoDemo() {
  const [isUndone, setIsUndone] = useState(false);

  return (
    <section className="mt-28 overflow-hidden bg-tan">
      <div className="mx-auto grid max-w-page grid-cols-2 items-center gap-14 px-gutter pt-21 max-md:grid-cols-1 max-md:gap-5">
        <div className="pb-21 max-md:pb-3">
          <h2 className="font-display text-title text-balance">Wrong drawer? Pull it back out</h2>
          <p className="mt-3.5 mb-6.5 max-w-[560px] text-[19px] text-[#59443a]">
            Kendall only files into folders you've made. Every move can be undone, nothing gets overwritten, and when it
            isn't sure, it asks you.
          </p>
          <button
            type="button"
            onClick={() => setIsUndone(!isUndone)}
            className={`${buttonStyle} bg-accent text-white shadow-[0_5px_0_#38241a]`}
          >
            {isUndone ? "Redo" : "Undo"}
          </button>
          <p role="status" className="mt-5 font-semibold">
            {isUndone ? "roadmap.docx is back in Dump" : "roadmap.docx is in Finance"}
          </p>
        </div>

        <div aria-hidden="true" className="relative h-105 self-end max-md:h-67.5">
          <div
            className={`absolute top-10 left-1/2 -ml-27.5 flex h-72.5 w-55 flex-col gap-[15px] rounded-md bg-white p-6 shadow-[0_14px_30px_#5b3e2b44] transition-transform duration-700 ease-spring max-md:top-6 max-md:h-57.5 ${
              isUndone ? "-translate-y-2.5 -rotate-6" : "translate-y-32.5 max-md:translate-y-15"
            }`}
          >
            <b className="text-2xl/[1.55]">Roadmap</b>
            <span className="h-2.5 rounded-md bg-tan" />
            <span className="h-2.5 w-[66%] rounded-md bg-tan" />
            <span className="h-2.5 rounded-md bg-tan" />
            <span className="h-2.5 w-[66%] rounded-md bg-tan" />
          </div>
          <div className="absolute inset-x-0 bottom-0 flex h-52.5 flex-col items-center justify-center gap-6 rounded-t-[18px] border-14 border-b-0 border-wood-dark bg-wood-light max-md:h-37.5">
            <b className="rounded-lg bg-page px-6 pt-[11px] pb-[13px] font-display text-[29px]/none ring-4 ring-[#7d5438]">
              Finance
            </b>
            <i className="h-6 w-32.5 rounded-[20px] bg-handle" />
          </div>
        </div>
      </div>
    </section>
  );
}
