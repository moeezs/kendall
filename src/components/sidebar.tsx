import logo from "../assets/logo.svg";
import { Icon, type IconName } from "./icon";

export type Screen = "inbox" | "files" | "ask" | "projects" | "settings";

const ITEMS: { screen: Screen; label: string; icon: IconName }[] = [
  { screen: "inbox", label: "Inbox", icon: "inbox" },
  { screen: "files", label: "Files", icon: "folder" },
  { screen: "ask", label: "Ask", icon: "chat" },
  { screen: "projects", label: "Projects", icon: "document" },
  { screen: "settings", label: "Settings", icon: "settings" },
];

export function Logo() {
  return (
    <span className="flex items-center gap-2.5 text-[19px] font-bold">
      <img src={logo} alt="" className="size-7" />
      Kendall
    </span>
  );
}

interface SidebarProps {
  current: Screen;
  onChange: (screen: Screen) => void;
  filingLabel: string;
  providerLabel: string;
}

export function Sidebar({ current, onChange, filingLabel, providerLabel }: SidebarProps) {
  return (
    <nav aria-label="Main" className="flex w-54 flex-none flex-col gap-1 border-r border-line bg-panel px-3.5 py-5.5">
      <div className="px-2.5 pb-4.5">
        <Logo />
      </div>
      {ITEMS.map(({ screen, label, icon }) => (
        <button
          key={screen}
          type="button"
          aria-current={screen === current ? "page" : undefined}
          onClick={() => onChange(screen)}
          className={`flex min-h-11 items-center gap-2.75 rounded-control px-3 font-semibold ${
            screen === current ? "bg-selected" : "text-muted"
          }`}
        >
          <Icon name={icon} />
          {label}
        </button>
      ))}
      <div className="mt-auto px-3 pt-5.5 text-small text-muted">
        <div className="font-semibold text-ink">{filingLabel}</div>
        {providerLabel}
      </div>
    </nav>
  );
}
