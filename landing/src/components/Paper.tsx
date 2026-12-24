import { useRef, type PointerEvent } from "react";
import { prefersLessMotion, type Point } from "../motion";
import type { PaperInfo } from "./papers";

const DRAG_THRESHOLD = 6;
const FILED_SIZE = 0.46;

export async function flyIntoDrawer(paper: HTMLElement, from: Point, drawer: HTMLElement) {
  if (prefersLessMotion) return;
  const drawerBox = drawer.getBoundingClientRect();
  const x = drawerBox.left + drawerBox.width / 2 - from.x;
  const y = drawerBox.top - from.y;

  const halfway = {
    translate: `${x * 0.45}px ${y * 0.45 - 90}px`,
    rotate: x > 0 ? "18deg" : "-18deg",
    scale: getComputedStyle(paper).scale,
  };
  const aboveDrawer = { translate: `${x}px ${y - 46}px`, rotate: "0deg", scale: FILED_SIZE };
  const insideDrawer = { ...aboveDrawer, translate: `${x}px ${y + 66}px` };

  await paper.animate([{}, halfway, aboveDrawer], {
    duration: 760,
    easing: "cubic-bezier(.45,.05,.3,1)",
    fill: "forwards",
  }).finished;
  paper.style.zIndex = "3";
  await paper.animate([aboveDrawer, insideDrawer], { duration: 260, easing: "ease-in", fill: "forwards" }).finished;
}

type PaperProps = {
  paper: PaperInfo;
  isFlying: boolean;
  isFiled: boolean;
  throwDelay?: number;
  onFile: () => void;
  onDrag: (pointer: Point) => void;
  onDrop: (pointer: Point, hasMoved: boolean) => void;
};

export function Paper({ paper, isFlying, isFiled, throwDelay, onFile, onDrag, onDrop }: PaperProps) {
  const drag = useRef({ startX: 0, startY: 0, left: 0, top: 0, hasMoved: false });
  const isTaken = isFlying || isFiled;

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (isTaken) return;
    const { offsetLeft, offsetTop } = event.currentTarget;
    drag.current = {
      startX: event.clientX,
      startY: event.clientY,
      left: offsetLeft,
      top: offsetTop,
      hasMoved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    if (isTaken || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const { startX, startY, left, top } = drag.current;
    const x = event.clientX - startX;
    const y = event.clientY - startY;
    if (Math.hypot(x, y) > DRAG_THRESHOLD) drag.current.hasMoved = true;
    if (!drag.current.hasMoved) return;
    event.currentTarget.style.left = `${left + x}px`;
    event.currentTarget.style.top = `${top + y}px`;
    onDrag({ x: event.clientX, y: event.clientY });
  }

  function drop(event: PointerEvent<HTMLButtonElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    onDrop({ x: event.clientX, y: event.clientY }, drag.current.hasMoved && !isTaken);
  }

  // Browsers also send a click after a drag, which must not file the paper.
  function click() {
    if (!drag.current.hasMoved && !isTaken) onFile();
    drag.current.hasMoved = false;
  }

  return (
    <button
      type="button"
      id={paper.file}
      aria-label={`File ${paper.file}`}
      onPointerDown={startDrag}
      onPointerMove={move}
      onPointerUp={drop}
      onPointerCancel={drop}
      onClick={click}
      style={{ animationDelay: `${throwDelay}ms` }}
      className={`absolute z-5 flex cursor-grab touch-none flex-col gap-[9px] rounded text-left text-ink shadow-[0_10px_22px_#0005] transition-shadow duration-200 select-none hover:shadow-[0_16px_30px_#0008] active:z-8 active:cursor-grabbing max-md:scale-72 ${
        paper.className
      } ${throwDelay === undefined ? "" : "animate-throw"} ${isFiled ? "invisible" : ""}`}
    >
      {paper.title && <b className="text-base/[1.15]">{paper.title}</b>}
      {Array.from({ length: paper.lines ?? 0 }, (_, line) => (
        <span key={line} className={`h-1.5 rounded bg-tan ${line % 2 ? "w-[70%]" : ""}`} />
      ))}
      {paper.art}
      {paper.amount && <strong className="mt-auto text-[17px]/[1.1]">{paper.amount}</strong>}
      {!isTaken && (
        <small className="pointer-events-none absolute top-[calc(100%+7px)] left-1/2 -translate-x-1/2 text-[13px]/none font-semibold whitespace-nowrap text-[#ead9ca]">
          {paper.file}
        </small>
      )}
    </button>
  );
}
