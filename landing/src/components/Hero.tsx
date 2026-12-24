import { useEffect, useRef, useState, type PointerEvent } from "react";
import { centerOf, prefersLessMotion, wait, type Point } from "../motion";
import { useIsPhone } from "../useIsPhone";
import { useOnScreen } from "../useOnScreen";
import { Cabinet } from "./Cabinet";
import { DownloadLink, type DownloadProps } from "./DownloadLink";
import { Nav } from "./Nav";
import { flyIntoDrawer, Paper } from "./Paper";
import { PAPERS, type PaperInfo } from "./papers";

export function Hero({ release, onDownload }: DownloadProps) {
  const stage = useRef<HTMLDivElement>(null);
  const cabinet = useRef<HTMLDivElement>(null);
  const hasShownDragHint = useRef(false);

  const [current, setCurrent] = useState<PaperInfo>();
  const [requested, setRequested] = useState<PaperInfo[]>([]);
  const [filed, setFiled] = useState<PaperInfo[]>([]);
  const [throwCount, setThrowCount] = useState(0);
  const [isThrowing, setIsThrowing] = useState(false);
  const [isAutomatic, setIsAutomatic] = useState(!prefersLessMotion);

  const [speech, setSpeech] = useState({ text: "Right. Let's see.", id: 0 });
  const [lookingAt, setLookingAt] = useState<Point>();
  const [openFolder, setOpenFolder] = useState<string>();
  const [isHappy, setIsHappy] = useState(false);

  const isOnScreen = useOnScreen(stage);
  const isPhone = useIsPhone();
  const papers = PAPERS.filter((paper) => !(isPhone && paper.isHiddenOnPhone));
  const papersLeft = papers.filter((paper) => !filed.includes(paper));
  const nextRequested = requested.find((paper) => papersLeft.includes(paper));
  const next = nextRequested ?? (isAutomatic && isOnScreen ? papersLeft[0] : undefined);
  const isWorking = Boolean(current) || isThrowing;

  function say(text: string) {
    setSpeech(({ id }) => ({ text, id: id + 1 }));
  }

  async function filePaper(paper: PaperInfo, signal: AbortSignal) {
    const paperElement = document.getElementById(paper.file)!;
    const drawer = document.getElementById(paper.folder)!;
    setLookingAt(centerOf(paperElement));
    say(paper.speech);
    await wait(420, signal);

    setOpenFolder(paper.folder);
    setLookingAt(centerOf(drawer));
    await flyIntoDrawer(paperElement, centerOf(paperElement), drawer);

    setFiled([...filed, paper]);
    setOpenFolder(undefined);
    setIsHappy(true);
    await wait(460, signal);

    setIsHappy(false);
    if (papersLeft.length === 1) say("Done. Poke me for more.");
    else await wait(380, signal);
    setCurrent(undefined);
  }

  useEffect(() => {
    if (!next || isWorking) return;
    if (filed.length !== 2 || nextRequested || hasShownDragHint.current) {
      setCurrent(next);
      return;
    }
    hasShownDragHint.current = true;
    say("Or drag me one.");
    const timer = setTimeout(() => setCurrent(next), 1300);
    return () => clearTimeout(timer);
  }, [next, isWorking]);

  useEffect(() => {
    if (!current) return;
    const controller = new AbortController();
    filePaper(current, controller.signal);
    return () => controller.abort();
  }, [current]);

  useEffect(() => {
    if (!isThrowing) return;
    const controller = new AbortController();
    wait(1500, controller.signal).then(() => setIsThrowing(false));
    return () => controller.abort();
  }, [isThrowing]);

  function poke() {
    if (isWorking) return say("I'm working here.");
    if (papersLeft.length > 0) return say("Hey.");
    setFiled([]);
    setRequested([]);
    setThrowCount(throwCount + 1);
    setIsThrowing(true);
    setIsAutomatic(!prefersLessMotion);
    say("Oh, come on.");
  }

  function dragPaper(pointer: Point) {
    setLookingAt(pointer);
    setIsHappy(true);
  }

  function dropPaper(paper: PaperInfo, { x, y }: Point, hasMoved: boolean) {
    setIsHappy(false);
    if (!hasMoved) return;
    const box = cabinet.current!.getBoundingClientRect();
    const isOverCabinet = x > box.left - 30 && x < box.right + 30 && y > box.top - 50 && y < box.bottom + 20;
    if (isOverCabinet) setRequested([...requested, paper]);
    else say("Bit closer.");
  }

  function followMouse(event: PointerEvent) {
    if (!isWorking && event.pointerType === "mouse") setLookingAt({ x: event.clientX, y: event.clientY });
  }

  return (
    <header id="top" onPointerMove={followMouse} className="relative overflow-hidden bg-dark text-page">
      <Nav />
      <div className="relative z-1 mx-auto max-w-page px-gutter pt-6 text-center max-md:pt-7">
        <h1 className="mx-auto max-w-[820px] font-display text-[clamp(42px,6.6vw,84px)]/[0.98] font-extrabold tracking-[-0.025em] text-balance">
          You drop it. Kendall files it.
        </h1>
        <p className="mx-auto mt-4 mb-5.5 max-w-[620px] text-xl/[1.55] text-balance text-[#ead9ca]">
          A free Mac app that reads each file, puts it in the right folder, and finds it again when you ask. Bring your
          own API key, or run it locally.
        </p>
        <DownloadLink release={release} onDownload={onDownload} />
        <small className="mt-4.5 block text-[15px] text-[#d8c5b4]">{release.note}</small>
      </div>

      <div ref={stage} className="relative mx-auto mt-1.5 h-[470px] max-w-[1320px] max-md:h-[566px]">
        <div
          role="status"
          className="absolute bottom-78 left-[calc(50%+178px)] z-7 max-w-[min(235px,calc(37vw-190px))] text-xl/[1.15] font-bold text-ink max-lg:bottom-[358px] max-lg:left-1/2 max-lg:ml-10 max-lg:max-w-[235px] max-md:bottom-[342px] max-md:-ml-5 max-md:max-w-[190px] max-md:text-[17px]"
        >
          <div
            key={speech.id}
            className="origin-bottom-left animate-pop rounded-[18px] rounded-bl-sm bg-page px-4.5 py-[13px] font-display"
          >
            {speech.text}
          </div>
        </div>

        <Cabinet ref={cabinet} lookingAt={lookingAt} openFolder={openFolder} isHappy={isHappy} />

        {papers.map((paper, index) => (
          <Paper
            // A new key gives each thrown paper a fresh element, back in its starting place.
            key={`${paper.file}-${throwCount}`}
            paper={paper}
            isFlying={paper === current}
            isFiled={filed.includes(paper)}
            throwDelay={throwCount > 0 ? index * 70 : undefined}
            onFile={() => setRequested([...requested, paper])}
            onDrag={dragPaper}
            onDrop={(pointer, hasMoved) => dropPaper(paper, pointer, hasMoved)}
          />
        ))}

        <button
          type="button"
          aria-label={papersLeft.length > 0 ? "Poke Kendall" : "Throw the papers back out"}
          onClick={poke}
          className="absolute bottom-5.5 left-1/2 z-4 -ml-[175px] h-[342px] w-[350px] rounded-[14px] max-md:-ml-35 max-md:h-75 max-md:w-70"
        />
        <button
          type="button"
          aria-label={isAutomatic ? "Pause animation" : "Play animation"}
          onClick={() => setIsAutomatic(!isAutomatic)}
          className={`absolute right-3.5 -bottom-1 z-9 p-3.5 opacity-75 hover:opacity-100 ${
            papersLeft.length > 0 ? "" : "invisible"
          }`}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 fill-current">
            <path d={isAutomatic ? "M3 2h3.5v12H3zM9.5 2H13v12H9.5z" : "M4 2l10 6-10 6z"} />
          </svg>
        </button>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-11.5 border-t-6 border-wood bg-wood-dark" />
    </header>
  );
}
