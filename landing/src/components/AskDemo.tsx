import { useEffect, useRef, useState } from "react";
import { prefersLessMotion, typeText, wait } from "../motion";
import { useOnScreen } from "../useOnScreen";
import { TypedText } from "./TypedText";

const QUESTIONS = [
  {
    text: "When is my next assignment due?",
    answer: "Assignment 3 for CS 240 is due Friday, January 15 at 11:59 pm.",
    file: "assignment-3.pdf",
    location: "School, page 1",
    context: "Hash tables and collision handling.",
    highlight: "Due Friday, January 15 at 11:59 pm.",
    card: 2,
  },
  {
    text: "Can I get a llama?",
    answer: "No. Your lease rules out farm animals, and names llamas.",
    file: "lease.pdf",
    location: "Home, page 9",
    context: "Pets are limited to two cats or one dog.",
    highlight: "No farm animals, including llamas.",
    card: 6,
  },
  {
    text: "How much was the hydro bill?",
    answer: "$84.20, and it is due January 4.",
    file: "hydro-bill.pdf",
    location: "Finance, page 1",
    context: "Billing period: November 1 to 30.",
    highlight: "Total due: $84.20 by January 4.",
    card: 4,
  },
];

const CARDS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

export function AskDemo() {
  const chatWindow = useRef<HTMLDivElement>(null);
  const isOnScreen = useOnScreen(chatWindow, 0.4);

  const [request, setRequest] = useState({ question: QUESTIONS[0], hasStarted: false });
  const [source, setSource] = useState(QUESTIONS[0]);
  const [questionLength, setQuestionLength] = useState(Infinity);
  const [answerLength, setAnswerLength] = useState(Infinity);
  const [raisedCard, setRaisedCard] = useState<number>();
  const [isFound, setIsFound] = useState(false);

  const { question, hasStarted } = request;
  const isAnswered = answerLength >= question.answer.length;

  async function answer(signal: AbortSignal) {
    if (!prefersLessMotion) {
      setQuestionLength(0);
      setAnswerLength(0);
      setRaisedCard(undefined);
      setIsFound(false);
      await typeText(question.text, 28, setQuestionLength, signal);
      await wait(250, signal);
      for (let step = 0; step <= CARDS.length + question.card; step++) {
        setRaisedCard(step % CARDS.length);
        await wait(70, signal);
      }
    }
    setRaisedCard(question.card);
    setIsFound(true);
    setSource(question);
    if (prefersLessMotion) return;
    await wait(250, signal);
    await typeText(question.answer, 16, setAnswerLength, signal);
  }

  useEffect(() => {
    if (isOnScreen && !hasStarted) setRequest({ question, hasStarted: true });
  }, [isOnScreen]);

  useEffect(() => {
    if (!hasStarted) return;
    const controller = new AbortController();
    answer(controller.signal);
    return () => controller.abort();
  }, [request]);

  function cardStyle(card: number) {
    if (card !== raisedCard) return "border-line bg-panel";
    return isFound ? "-translate-y-1.5 -rotate-5 border-accent bg-accent" : "-translate-y-1.5 border-line bg-tan";
  }

  return (
    <section id="ask" className="mx-auto max-w-page px-gutter pt-26 text-center">
      <h2 className="font-display text-title text-balance">Ask, and it opens the right drawer</h2>
      <p className="mx-auto mt-3.5 max-w-[560px] text-[19px] text-mute">
        Type a question in plain words. Kendall answers from your files and shows you the line it read.
      </p>
      <div role="group" aria-label="Sample questions" className="mt-7 mb-6 flex flex-wrap justify-center gap-2.5">
        {QUESTIONS.map((item) => (
          <button
            key={item.text}
            type="button"
            aria-pressed={item === question}
            onClick={() => setRequest({ question: item, hasStarted: true })}
            className="min-h-11.5 rounded-xl border-2 border-line bg-white px-4.5 text-base/[1.55] font-semibold aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white"
          >
            {item.text}
          </button>
        ))}
      </div>

      <div
        ref={chatWindow}
        className="mx-auto max-w-[820px] overflow-hidden rounded-[20px] border border-line bg-white text-left shadow-[0_30px_60px_-28px_#5b3e2b77]"
      >
        <div className="flex items-center gap-[7px] border-b border-line bg-panel px-4.5 py-3.5">
          <i className="size-3 rounded-full bg-[#cdb9a7]" />
          <i className="size-3 rounded-full bg-[#cdb9a7]" />
          <i className="size-3 rounded-full bg-[#cdb9a7]" />
          <span className="ml-2.5 text-base/[1.55] font-bold">Ask</span>
        </div>
        <div className="flex min-h-96 flex-col gap-4.5 p-[clamp(18px,4vw,34px)]">
          <p className="min-h-13 self-end rounded-2xl rounded-br-sm bg-tan px-4.5 py-3 font-semibold">
            <TypedText text={question.text} length={questionLength} />
          </p>
          <div aria-hidden="true" className="flex h-16.5 gap-[7px]">
            {CARDS.map((card) => (
              <i key={card} className={`h-15 w-11.5 rounded border transition-all duration-250 ease-spring ${cardStyle(card)}`} />
            ))}
          </div>
          <p className="min-h-14.5 text-xl/[1.45]">
            <TypedText text={question.answer} length={answerLength} />
          </p>
          <div
            className={`rounded-[14px] border border-line px-4.5 py-4 transition-[opacity,translate] duration-400 ease-spring ${
              isAnswered ? "" : "translate-y-4.5 opacity-0"
            }`}
          >
            <div className="mb-2 flex flex-wrap gap-x-3 gap-y-0.5">
              <b>{source.file}</b>
              <span className="text-mute">{source.location}</span>
            </div>
            <p>
              {source.context}{" "}
              <mark
                className={`bg-linear-to-r from-[#dcc3ad] to-[#dcc3ad] bg-no-repeat px-[3px] py-0.5 text-inherit transition-[background-size] delay-300 duration-700 ease-soft ${
                  isAnswered ? "bg-size-[100%_100%]" : "bg-size-[0_100%]"
                }`}
              >
                {source.highlight}
              </mark>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
