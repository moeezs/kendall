import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { describeError } from "../lib/errors";
import { getConfig, getProvider, PROVIDERS, saveConfig, saveProvider, type Provider, type ProviderConfig } from "../services/llm";

const DEFAULT_CONFIG = (provider: Provider): ProviderConfig =>
  Object.fromEntries(provider.fields.map((f) => [f.key, f.defaultValue ?? ""]));

/** Choose an AI provider and connect to it. The fields come from the provider itself. */
export function AISetup({ onConnected }: { onConnected?: (provider: Provider) => void }) {
  const [selected, setSelected] = useState<Provider>(PROVIDERS[0]);
  const [config, setConfig] = useState<ProviderConfig>(DEFAULT_CONFIG(PROVIDERS[0]));
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);

  async function show(provider: Provider) {
    setSelected(provider);
    setStatus(null);
    setConfig(await getConfig(provider));
  }

  useEffect(() => {
    getProvider()
      .then((current) => show(current ?? PROVIDERS[0]))
      .catch((err) => setStatus({ ok: false, message: describeError(err) }));
  }, []);

  async function connect() {
    setChecking(true);
    setStatus(null);
    try {
      await selected.check(config);
      await saveConfig(selected, config);
      await saveProvider(selected);
      setStatus({ ok: true, message: `Connected. Kendall is using ${selected.label}.` });
      onConnected?.(selected);
    } catch (err) {
      setStatus({ ok: false, message: describeError(err) });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {PROVIDERS.map((provider) => (
          <button
            key={provider.id}
            type="button"
            aria-pressed={provider.id === selected.id}
            disabled={checking}
            onClick={() => show(provider)}
            className={`flex-1 text-left px-4 py-3 rounded-lg border transition-colors cursor-pointer ${
              provider.id === selected.id
                ? "border-[#adc6ff] bg-[#adc6ff]/10"
                : "border-[#474848]/30 bg-white/5 hover:bg-white/10"
            }`}
          >
            <span className="block text-sm font-bold text-[#e7e5e5]">{provider.label}</span>
            <span className="block text-xs text-[#acabab] mt-1">{provider.description}</span>
          </button>
        ))}
      </div>

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          connect();
        }}
      >
        {selected.fields.map((field) => (
          <div key={`${selected.id}.${field.key}`}>
            <label htmlFor={`ai-${field.key}`} className="text-sm font-semibold text-[#e7e5e5] block mb-1">
              {field.label}
            </label>
            <input
              id={`ai-${field.key}`}
              type={field.secret ? "password" : "text"}
              autoComplete="off"
              spellCheck={false}
              value={config[field.key] ?? ""}
              placeholder={field.placeholder}
              onChange={(e) => setConfig({ ...config, [field.key]: e.target.value })}
              className="w-full bg-[#18181b] border border-[#474848]/50 rounded-lg px-3 py-2 text-sm text-[#e7e5e5] placeholder:text-[#acabab]/50 focus:outline-none focus:border-[#adc6ff]/50"
            />
            <p className="text-xs text-[#acabab] mt-1.5">
              {field.help}{" "}
              <button type="button" onClick={() => openUrl(field.link.url)} className="text-[#adc6ff] hover:underline cursor-pointer">
                {field.link.label}
              </button>
            </p>
          </div>
        ))}

        <button
          type="submit"
          disabled={checking || selected.fields.some((f) => !config[f.key]?.trim())}
          className="px-4 py-2 bg-[#adc6ff] text-[#003d87] text-sm font-bold rounded-lg hover:bg-[#97b9ff] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {checking ? "Checking..." : "Connect"}
        </button>
      </form>

      <p role="status" className={`text-sm ${status?.ok ? "text-green-400" : "text-red-400"}`}>
        {status?.message}
      </p>
    </div>
  );
}
