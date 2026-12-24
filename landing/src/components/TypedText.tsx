export function TypedText({ text, length }: { text: string; length: number }) {
  const isTyping = length > 0 && length < text.length;
  return (
    <>
      {text.slice(0, length)}
      {isTyping && <span className="-mr-[3px] ml-0.5 inline-block h-[1em] w-[3px] bg-accent align-[-0.12em]" />}
    </>
  );
}
