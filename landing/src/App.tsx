import { AskDemo } from "./components/AskDemo";
import { DraftDemo } from "./components/DraftDemo";
import { Faq } from "./components/Faq";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { Privacy } from "./components/Privacy";
import { UndoDemo } from "./components/UndoDemo";
import { useRelease } from "./useRelease";

export default function App() {
  const release = useRelease();

  return (
    <>
      <Hero release={release} />
      <main>
        <AskDemo />
        <UndoDemo />
        <DraftDemo />
        <Privacy />
        <Faq />
      </main>
      <Footer release={release} />
    </>
  );
}
