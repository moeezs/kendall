interface PromptBoxProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  icon: string;
  disabled: boolean;
  rows: number;
  maxHeight: number;
}

export function PromptBox({ value, onChange, onSubmit, placeholder, icon, disabled, rows, maxHeight }: PromptBoxProps) {
  function growToFit(textarea: HTMLTextAreaElement) {
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
  }

  return (
    <div className="shrink-0 bg-[#202022] rounded-xl p-1 border border-[#474848]/30 focus-within:border-[#adc6ff]/50 transition-all">
      <div className="flex items-end gap-2 px-3 py-2">
        <textarea
          placeholder={placeholder}
          value={value}
          rows={rows}
          disabled={disabled}
          onChange={(e) => {
            onChange(e.target.value);
            growToFit(e.target);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSubmit();
            }
          }}
          className="flex-1 bg-transparent border-none text-[#e7e5e5] placeholder:text-[#acabab]/50 text-sm py-2 resize-none outline-none disabled:opacity-50"
        />
        <button
          onClick={onSubmit}
          disabled={disabled || !value.trim()}
          className="mb-1 flex items-center justify-center h-8 w-8 bg-[#18181b] border border-[#2b2c2c] text-[#adc6ff] rounded-sm hover:border-[#adc6ff]/50 hover:bg-[#2b2c2c] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]">{icon}</span>
        </button>
      </div>
    </div>
  );
}
