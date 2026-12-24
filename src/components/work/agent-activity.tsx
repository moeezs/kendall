import type { AgentStep } from "../../services/documents";

const PHASES: Record<AgentStep["phase"], { icon: string; color: string }> = {
  researching: { icon: "search", color: "text-yellow-400" },
  planning: { icon: "edit_note", color: "text-[#adc6ff]" },
  writing: { icon: "draw", color: "text-purple-400" },
  refining: { icon: "auto_fix_high", color: "text-orange-400" },
  done: { icon: "check_circle", color: "text-green-400" },
  error: { icon: "error", color: "text-red-400" },
};

export function AgentActivity({ steps, isWorking }: { steps: AgentStep[]; isWorking: boolean }) {
  return (
    <div className="shrink-0 bg-[#202022] rounded-xl border border-[#474848]/20 overflow-hidden">
      <div className="px-4 py-2 bg-[#28282a] border-b border-[#474848]/20 flex items-center gap-2">
        <span
          className={`material-symbols-outlined text-sm ${isWorking ? "text-[#adc6ff] animate-pulse" : "text-green-400"}`}
        >
          {isWorking ? "manufacturing" : "check_circle"}
        </span>
        <span className="text-[10px] font-bold text-[#acabab] uppercase tracking-widest">Agent Activity</span>
      </div>
      <div className="px-4 py-3 space-y-2 max-h-36 overflow-y-auto">
        {steps.map((step, i) => {
          const isCurrent = isWorking && i === steps.length - 1;
          const { icon, color } = PHASES[step.phase];
          return (
            <div key={i} className={`flex items-start gap-2 ${isCurrent ? "" : "opacity-60"}`}>
              <span
                className={`material-symbols-outlined text-sm mt-0.5 shrink-0 ${color} ${isCurrent ? "animate-pulse" : ""}`}
              >
                {icon}
              </span>
              <div className="min-w-0">
                <p className="text-xs text-[#e7e5e5]">{step.message}</p>
                {step.detail && (
                  <pre className="text-[10px] text-[#acabab]/60 mt-1 whitespace-pre-wrap font-mono">{step.detail}</pre>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
