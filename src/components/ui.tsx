import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Icon, IconTile, type IconName } from "./icon";

const CONTROL = "min-h-11 rounded-control border font-semibold whitespace-nowrap disabled:opacity-60";

const BUTTON_STYLES = {
  primary: "border-accent bg-accent px-4 text-white",
  secondary: "border-line-control bg-white px-4 text-ink",
  quiet: "border-transparent px-2.5 text-accent",
  danger: "border-danger bg-danger px-4 text-white",
};

interface ButtonProps extends ComponentProps<"button"> {
  variant?: keyof typeof BUTTON_STYLES;
}

export function Button({ variant = "secondary", className = "", ...props }: ButtonProps) {
  return <button type="button" className={`${CONTROL} ${BUTTON_STYLES[variant]} ${className}`} {...props} />;
}

/** A button that stays pressed, such as a folder filter. */
export function Toggle({ pressed, ...props }: ComponentProps<"button"> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`${CONTROL} border-line-control px-4 ${pressed ? "bg-selected" : "bg-white"}`}
      {...props}
    />
  );
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`${CONTROL} border-line-control bg-white px-3 ${className}`} {...props} />;
}

export function ExternalLink({ url, children }: { url: string; children: ReactNode }) {
  return (
    <button type="button" onClick={() => openUrl(url)} className="text-accent underline hover:text-ink">
      {children}
    </button>
  );
}

interface TextFieldProps extends ComponentProps<"input"> {
  id: string;
  label: string;
  error?: string;
  /** A button shown to the right of the input. */
  action?: ReactNode;
}

export function TextField({ id, label, error, action, ...props }: TextFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id={id}
          autoComplete="off"
          aria-invalid={Boolean(error)}
          aria-describedby={error && `${id}-error`}
          className={`min-h-11 w-full min-w-0 rounded-control bg-white px-3.5 placeholder:text-muted ${
            error ? "border-2 border-danger" : "border border-line-input"
          }`}
          {...props}
        />
        {action}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function PageHeader({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-title wrap-anywhere">{title}</h1>
        <p className="mt-1 text-muted">{detail}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </header>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-7.5">
      <div className={`flex items-center justify-between gap-3 ${action ? "mb-1.5 min-h-11" : "mb-2.5"}`}>
        <h2 className="text-section">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-white">{children}</div>
  );
}

interface RowProps {
  icon?: IconName;
  name: string;
  detail: string;
  /** A folder label, status or buttons. */
  children?: ReactNode;
}

export function Row({ icon, name, detail, children }: RowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4 py-3">
      {icon && <IconTile name={icon} />}
      <div className="min-w-0 flex-[1_1_210px]">
        <div className="font-semibold wrap-anywhere">{name}</div>
        <div className="text-small text-muted wrap-anywhere">{detail}</div>
      </div>
      {children}
    </div>
  );
}

export function FolderLabel({ name }: { name: string }) {
  return (
    <span className="inline-flex w-26 items-center gap-1.75 text-small font-semibold text-accent">
      <Icon name="folder" className="size-4.5" />
      <span className="truncate">{name}</span>
    </span>
  );
}

export function RowStatus({ children }: { children: ReactNode }) {
  return <span className="text-small font-semibold text-muted">{children}</span>;
}

export function Banner({ title, detail, children }: { title: string; detail: string; children?: ReactNode }) {
  return (
    <div
      role="status"
      className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-card bg-selected px-4 py-3.5"
    >
      <div className="min-w-0 flex-[1_1_280px]">
        <div className="font-bold">{title}</div>
        <div className="text-small text-accent">{detail}</div>
      </div>
      {children}
    </div>
  );
}

interface EmptyStateProps {
  icon: IconName;
  title: string;
  detail: string;
  children?: ReactNode;
}

export function EmptyState({ icon, title, detail, children }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center rounded-card border border-line bg-white px-5 py-11 text-center">
      <IconTile name={icon} />
      <div className="mt-3 text-[19px] font-bold">{title}</div>
      <p className="mt-1 max-w-110 text-muted">{detail}</p>
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

interface ChoiceCardProps {
  title: string;
  detail: string;
  chosen: boolean;
  onChoose: () => void;
}

export function ChoiceCard({ title, detail, chosen, onChoose }: ChoiceCardProps) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onChoose}
      className={`min-w-0 flex-[1_1_240px] rounded-card border-2 p-4 text-left ${
        chosen ? "border-accent bg-panel" : "border-line bg-white"
      }`}
    >
      <span className="block text-[17px] font-bold">{title}</span>
      <span className="mt-0.75 block text-small text-muted">{detail}</span>
    </button>
  );
}

interface DialogProps {
  title: string;
  detail: string;
  onClose: () => void;
  children?: ReactNode;
  /** The button that does the task. Cancel is added to its left. */
  action?: ReactNode;
}

/** Put it inside a <form> to make Return press the action. */
export function Dialog({ title, detail, onClose, children, action }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  // A layout effect closes the dialog while it is still on the page, which returns the focus.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-[calc(100%-32px)] max-w-110 rounded-drop bg-white p-6.5 text-ink shadow-[0_20px_60px_#00000055] backdrop:bg-dark/60"
    >
      <h2 className="text-[21px] leading-tight font-bold">{title}</h2>
      <p className="mt-1.5 text-muted">{detail}</p>
      {children && <div className="mt-4">{children}</div>}
      <div className="mt-5.5 flex flex-wrap justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        {action}
      </div>
    </dialog>
  );
}
