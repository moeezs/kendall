import { useEffect, useRef, type RefObject } from "react";
import { centerOf, type Point } from "../motion";

const FOLDERS = ["Finance", "School", "Work", "Home"];
const FACE = "relative flex h-28 justify-center gap-6.5 pt-5.5 max-md:h-25 max-md:pt-4";
const DRAWER_FRONT =
  "absolute inset-0 flex flex-col items-center justify-center gap-[9px] rounded-lg bg-wood-light inset-shadow-[0_-5px_0_#a57450]";

function Top() {
  return <div className="-mx-2.5 h-4 rounded-t-lg rounded-b-[3px] bg-wood-light" />;
}

function Handle() {
  return <i className="h-[11px] w-11 rounded-full bg-handle" />;
}

function Eye({ target }: { target?: Point }) {
  const eye = useRef<HTMLSpanElement>(null);
  const pupil = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!target) return;
    const center = centerOf(eye.current!);
    const angle = Math.atan2(target.y - center.y, target.x - center.x);
    pupil.current!.style.translate = `${Math.cos(angle) * 9}px ${Math.sin(angle) * 11}px`;
  }, [target]);

  return (
    <span ref={eye} className="relative h-12.5 w-10.5 animate-blink overflow-hidden rounded-[50%] bg-white">
      <i
        ref={pupil}
        className="absolute top-1/2 left-1/2 -mt-[11px] -ml-2.5 h-[23px] w-[21px] rounded-[50%] bg-deep transition-[translate] duration-250 ease-soft"
      >
        <i className="absolute top-1 left-1 size-[7px] rounded-full bg-white" />
      </i>
    </span>
  );
}

type CabinetProps = {
  ref: RefObject<HTMLDivElement | null>;
  lookingAt?: Point;
  openFolder?: string;
  isHappy: boolean;
};

export function Cabinet({ ref, lookingAt, openFolder, isHappy }: CabinetProps) {
  return (
    <div ref={ref} className="absolute bottom-5.5 left-1/2 -ml-[165px] w-[330px] max-md:-ml-33 max-md:w-66">
      <Top />
      <div className={`${FACE} bg-wood`}>
        <Eye target={lookingAt} />
        <Eye target={lookingAt} />
        <span
          className={`absolute left-1/2 rounded-b-[30px] border-b-5 border-deep transition-all duration-200 ${
            isHappy ? "bottom-1.5 -ml-5 h-5 w-10 bg-deep" : "bottom-3 -ml-[15px] h-3 w-7.5"
          }`}
        />
      </div>
      <div className="grid grid-cols-2 gap-2.5 bg-wood-dark p-2.5">
        {FOLDERS.map((folder) => (
          <div key={folder} id={folder} className="relative h-23 max-md:h-19">
            <div className="absolute inset-0 rounded-md bg-[#22150e]" />
            <div
              className={`${DRAWER_FRONT} transition-[translate,scale,box-shadow] duration-320 ease-spring ${
                folder === openFolder ? "z-4 translate-y-9.5 scale-107 shadow-[0_14px_20px_#0007]" : "z-2"
              }`}
            >
              <b className="rounded-[5px] bg-page px-[11px] pt-1.5 pb-[7px] font-display text-base/none text-ink ring-2 ring-[#7d5438]">
                {folder}
              </b>
              <Handle />
            </div>
          </div>
        ))}
      </div>
      <div className="h-[15px]" />
    </div>
  );
}

export function SleepingCabinet() {
  return (
    <div aria-hidden="true" className="relative mr-10 w-[270px] flex-none max-md:mx-auto">
      <div className="font-display leading-[normal] font-extrabold *:absolute *:animate-snore">
        <span className="-top-7.5 right-1.5 text-[30px]">z</span>
        <span className="-top-15.5 -right-5.5 text-[40px] [animation-delay:0.5s]">z</span>
        <span className="-top-26 -right-15 text-[54px] [animation-delay:1s]">z</span>
      </div>
      <Top />
      <div className={`${FACE} bg-[#b78460]`}>
        <span className="mt-6.5 h-1.5 w-10.5 rounded-b-[20px] bg-deep" />
        <span className="mt-6.5 h-1.5 w-10.5 rounded-b-[20px] bg-deep" />
        <span className="absolute bottom-3 left-1/2 -ml-[7px] size-3.5 rounded-full border-5 border-deep" />
      </div>
      <div className="grid grid-cols-2 gap-2.5 bg-[#6d4630] p-2.5">
        {[1, 2].map((drawer) => (
          <div key={drawer} className="relative h-16">
            <div className={DRAWER_FRONT}>
              <Handle />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
