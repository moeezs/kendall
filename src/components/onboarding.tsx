import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { setSetting } from "../services/settings";
import { ensureKendallDirs, getKendallHome } from "../lib/paths";
import { registerKendallHome } from "../lib/native";
import { AISetup } from "./ai-setup";

interface OnboardingProps {
  onComplete: () => void;
}

export function OnboardingWizard({ onComplete }: OnboardingProps) {
  const [step, setStep] = useState(1);
  const [home, setHome] = useState("");
  const [aiLabel, setAiLabel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleStep1(kendallHome: string) {
    setLoading(true);
    setError(null);
    try {
      // Only save the folder once it has been accepted, so a refused one is never kept.
      await registerKendallHome(kendallHome);
      await setSetting("kendall_home", kendallHome);
      await ensureKendallDirs();
      setHome(kendallHome);
      setStep(2);
    } catch (err) {
      setError(typeof err === "string" ? err : "Failed to create directory. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleFinish() {
    setLoading(true);
    try {
      await setSetting("onboarding_complete", "true");
      onComplete();
    } catch (err) {
      setError("Failed to save settings. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="h-screen w-screen bg-[#18181b] flex items-center justify-center">
      <div className="max-w-lg w-full mx-4">
        {/* Step indicator */}
        <div className="flex items-center justify-center gap-2 mb-8">
          {[1, 2, 3].map((s) => (
            <div
              key={s}
              className={`w-2 h-2 rounded-full transition-colors ${
                s === step
                  ? "bg-[#adc6ff]"
                  : s < step
                    ? "bg-green-400"
                    : "bg-[#474848]/30"
              }`}
            />
          ))}
        </div>

        {/* Step 1: Welcome + Kendall Home */}
        {step === 1 && <Step1Welcome onNext={handleStep1} loading={loading} error={error} />}

        {/* Step 2: AI */}
        {step === 2 && (
          <div className="bg-[#202022] border border-[#474848]/20 rounded-xl p-8">
            <h2 className="text-lg font-bold text-[#e7e5e5] mb-2">Choose how Kendall thinks</h2>
            <p className="text-sm text-[#acabab] mb-6">
              Kendall uses AI to file documents, answer questions and write drafts. You can change this later.
            </p>
            <AISetup
              onConnected={(provider) => {
                setAiLabel(provider.label);
                setStep(3);
              }}
            />
            <button
              onClick={() => setStep(3)}
              className="mt-4 px-1 py-2 text-sm font-semibold text-[#acabab] hover:text-[#e7e5e5] transition-colors cursor-pointer"
            >
              Skip for now
            </button>
          </div>
        )}

        {/* Step 3: Done */}
        {step === 3 && <StepDone home={home} aiLabel={aiLabel} onFinish={handleFinish} loading={loading} error={error} />}
      </div>
    </div>
  );
}

// ── Step 1: Welcome + Kendall Home Directory ──

function Step1Welcome({
  onNext,
  loading,
  error,
}: {
  onNext: (path: string) => Promise<void>;
  loading: boolean;
  error: string | null;
}) {
  const [kendallHome, setKendallHome] = useState("");

  async function initDefault() {
    setKendallHome(await getKendallHome());
  }
  // Initialize default on mount
  if (!kendallHome) initDefault();

  async function pickFolder() {
    const folder = await open({
      directory: true,
      title: "Choose Kendall Home Directory",
    });
    if (folder) setKendallHome(folder);
  }

  return (
    <div className="bg-[#202022] border border-[#474848]/20 rounded-xl p-8">
      <div className="flex items-center gap-3 mb-6">
        <div className="p-3 bg-[#adc6ff]/10 rounded-xl">
          <span
            className="material-symbols-outlined text-[#adc6ff] text-3xl"
            style={{ fontVariationSettings: "'FILL' 1" }}
          >
            auto_mode
          </span>
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[#e7e5e5]">Welcome to Kendall</h1>
          <p className="text-sm text-[#acabab] mt-1">
            Your personal AI OS that lives on your machine.
          </p>
        </div>
      </div>

      <div className="mb-6">
        <label className="text-xs font-bold text-[#acabab] uppercase tracking-widest mb-2 block">
          Kendall Home Directory
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={kendallHome}
            readOnly
            className="flex-1 bg-[#18181b] border border-[#474848]/30 rounded-lg px-3 py-2 text-sm text-[#e7e5e5] placeholder:text-[#acabab]/50 focus:outline-none"
          />
          <button
            onClick={pickFolder}
            className="px-3 py-2 bg-white/10 hover:bg-white/15 text-white text-xs rounded-lg transition-colors cursor-pointer"
          >
            Browse
          </button>
        </div>
        <p className="text-xs text-[#acabab]/60 mt-2">
          This is where all your files, folders, and projects will live.
        </p>
      </div>

      {error && (
        <p className="text-xs text-red-400 bg-red-500/10 px-3 py-2 rounded-lg mb-4">{error}</p>
      )}

      <button
        onClick={() => onNext(kendallHome)}
        disabled={loading || !kendallHome}
        className="w-full px-4 py-2.5 bg-[#adc6ff] text-[#003d87] text-sm font-bold rounded-lg hover:bg-[#97b9ff] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        {loading ? "Setting up..." : "Continue"}
      </button>
    </div>
  );
}

// ── Step 3: Done ──

function StepDone({
  home,
  aiLabel,
  onFinish,
  loading,
  error,
}: {
  home: string;
  aiLabel: string | null;
  onFinish: () => Promise<void>;
  loading: boolean;
  error: string | null;
}) {
  return (
    <div className="bg-[#202022] border border-[#474848]/20 rounded-xl p-8 text-center">
      <div className="p-4 bg-green-500/10 rounded-full w-16 h-16 flex items-center justify-center mx-auto mb-4">
        <span
          className="material-symbols-outlined text-green-400 text-3xl"
          style={{ fontVariationSettings: "'FILL' 1" }}
        >
          check_circle
        </span>
      </div>

      <h2 className="text-xl font-bold text-[#e7e5e5] mb-2">You're All Set!</h2>
      <p className="text-sm text-[#acabab] mb-6">Here's your configuration:</p>

      <div className="space-y-2 text-left mb-6">
        <div className="flex items-center gap-2 bg-[#18181b] rounded-lg px-4 py-2.5">
          <span className="material-symbols-outlined text-green-400 text-sm">check_circle</span>
          <span className="text-sm text-[#e7e5e5]">
            Kendall Home: <span className="text-[#acabab]">{home}</span>
          </span>
        </div>
        <div className="flex items-center gap-2 bg-[#18181b] rounded-lg px-4 py-2.5">
          <span className="material-symbols-outlined text-green-400 text-sm">check_circle</span>
          <span className="text-sm text-[#e7e5e5]">
            AI: <span className="text-[#acabab]">{aiLabel ?? "Not set up. New files wait in Dump until you add it in Settings."}</span>
          </span>
        </div>
      </div>

      {error && (
        <p className="text-xs text-red-400 bg-red-500/10 px-3 py-2 rounded-lg mb-4">{error}</p>
      )}

      <button
        onClick={onFinish}
        disabled={loading}
        className="w-full px-4 py-2.5 bg-[#adc6ff] text-[#003d87] text-sm font-bold rounded-lg hover:bg-[#97b9ff] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        {loading ? "Saving..." : "Start Using Kendall"}
      </button>
    </div>
  );
}