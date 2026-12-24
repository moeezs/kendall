const QUESTIONS = [
  {
    question: "What do I need?",
    answer: "A Mac with Apple silicon, and either your own API key or a local model running in Ollama.",
  },
  {
    question: "Is it free?",
    answer:
      "Kendall is free. If you bring an API key, your provider's limits and prices apply. Running locally costs nothing.",
  },
  {
    question: "Which files can it read?",
    answer: "PDF, Word, plain text, Markdown, PNG and JPEG. Anything else stays where you left it.",
  },
  {
    question: "Will macOS warn me?",
    answer: "macOS may ask you to confirm an app from the internet. The release notes cover what to expect.",
  },
];

export function Faq() {
  return (
    <section className="mx-auto grid max-w-page grid-cols-[1fr_1.5fr] gap-12 px-gutter py-26 max-md:grid-cols-1 max-md:gap-5">
      <h2 className="font-display text-title text-balance">Before you download</h2>
      <div>
        {QUESTIONS.map(({ question, answer }, index) => (
          <details key={question} open={index === 0} className="group border-t-2 border-line">
            <summary className="flex min-h-16 list-none items-center text-xl/[1.55] font-bold after:ml-auto after:text-[28px] after:font-medium after:content-['+'] group-open:after:content-['−'] [&::-webkit-details-marker]:hidden">
              {question}
            </summary>
            <p className="pr-10 pb-6 text-mute">{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
