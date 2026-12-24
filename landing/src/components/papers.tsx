import type { ReactNode } from "react";

export type PaperInfo = {
  file: string;
  folder: string;
  speech: string;
  title?: string;
  lines?: number;
  amount?: string;
  art?: ReactNode;
  isHiddenOnPhone?: boolean;
  className: string;
};

const SHEET = "h-[154px] w-[122px] bg-white p-[13px]";

export const PAPERS: PaperInfo[] = [
  {
    file: "hydro-bill.pdf",
    folder: "Finance",
    speech: "Hydro bill. That's Finance.",
    title: "Hydro",
    lines: 2,
    amount: "$84.20",
    className: `${SHEET} top-[12%] left-[7%] -rotate-11 border-t-9 border-blue max-md:top-[calc(4%-31px)] max-md:left-[calc(4%-7px)]`,
  },
  {
    file: "assignment-3.pdf",
    folder: "School",
    speech: "Hash tables. School.",
    title: "CS 240",
    lines: 3,
    amount: "Due Jan 15",
    className: `${SHEET} top-[46%] left-[21%] rotate-8 border-t-9 border-brick max-md:top-[calc(2%-16px)] max-md:left-[calc(27%-25px)]`,
  },
  {
    file: "q4-roadmap.docx",
    folder: "Work",
    speech: "A roadmap with bars. Work.",
    title: "Q4 roadmap",
    art: (
      <div className="flex flex-1 items-end gap-1.5 *:flex-1 *:rounded-t-[3px] *:bg-sage">
        <i className="h-[35%]" />
        <i className="h-[60%]" />
        <i className="h-[48%]" />
        <i className="h-[90%]" />
      </div>
    ),
    className: `${SHEET} top-[4%] left-[87%] rotate-9 max-md:top-[calc(2%-15px)] max-md:left-[calc(76%-26px)]`,
  },
  {
    file: "IMG_4417.jpg",
    folder: "Home",
    speech: "Is that a leak? Home.",
    art: (
      <svg viewBox="0 0 100 74" className="w-full">
        <path fill="#b9cbd1" d="M0 0h100v74H0z" />
        <path fill="#7f9aa3" d="M0 48h100v26H0z" />
        <path fill="none" stroke="#5b3e2b" strokeWidth="7" d="M18 0v26h42v14" />
        <path fill="#4d7381" d="M60 48q9 11 0 14-9-3 0-14" />
      </svg>
    ),
    className:
      "top-[50%] left-[67%] h-28 w-34 -rotate-7 bg-white p-2 max-md:top-[calc(5%-22px)] max-md:left-[calc(50%-14px)]",
  },
  {
    file: "receipt.png",
    folder: "Finance",
    speech: "Coffee. Again. Finance.",
    title: "Coffee",
    lines: 3,
    amount: "$6.75",
    isHiddenOnPhone: true,
    className: "top-[1%] left-[23%] h-[154px] w-23 rotate-10 border-b-7 border-dotted border-dark bg-white p-[13px]",
  },
  {
    file: "lease.pdf",
    folder: "Home",
    speech: "Page 9 says no llamas. Home.",
    title: "Lease",
    lines: 4,
    art: <strong className="mt-auto -rotate-7 font-[cursive] text-[17px]/[1.1] text-blue">Signed</strong>,
    isHiddenOnPhone: true,
    className: `${SHEET} top-[52%] left-[88%] -rotate-13`,
  },
  {
    file: "notes.md",
    folder: "School",
    speech: "I can read this. Barely. School.",
    art: (
      <b className="-rotate-3 text-[17px]/[1.15]">
        mitosis!!
        <br />
        ch. 4
        <br />
        ask prof
      </b>
    ),
    isHiddenOnPhone: true,
    className: "top-[56%] left-[2%] size-29 rotate-5 bg-[#d3dbc4] p-[13px]",
  },
];
