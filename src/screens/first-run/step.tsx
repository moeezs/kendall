import type { ReactNode } from "react";
import { Logo } from "../../components/sidebar";

interface StepProps {
  number: number;
  title: string;
  detail: string;
  children: ReactNode;
  /** The buttons along the bottom. */
  footer: ReactNode;
}

export function Step({ number, title, detail, children, footer }: StepProps) {
  return (
    <div className="flex h-screen overflow-y-auto bg-panel px-4 py-8">
      <main className="m-auto w-full max-w-160 rounded-card border border-line bg-white p-[clamp(22px,5vw,48px)]">
        <div className="mb-7 flex items-center justify-between">
          <Logo />
          <span className="text-small font-medium text-muted">Step {number} of 3</span>
        </div>
        <h1 className="text-title">{title}</h1>
        <p className="mt-1.5 mb-5.5 text-muted">{detail}</p>
        {children}
        <div className="mt-8 flex flex-wrap justify-between gap-2">{footer}</div>
      </main>
    </div>
  );
}
