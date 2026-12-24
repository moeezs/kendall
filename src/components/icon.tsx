const PATHS = {
  inbox: "M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5",
  folder: "M3 6h6l2 3h10v10H3z",
  chat: "M4 5h16v11H10l-5 4v-4H4z",
  document: "M6 3h9l4 4v14H6zM9 12h7M9 16h7",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4",
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      strokeLinejoin="round"
      strokeLinecap="round"
      className={`flex-none fill-none stroke-current stroke-[1.7] ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconTile({ name }: { name: IconName }) {
  return (
    <span className="flex size-9.5 flex-none items-center justify-center rounded-[9px] bg-panel text-accent">
      <Icon name={name} />
    </span>
  );
}
