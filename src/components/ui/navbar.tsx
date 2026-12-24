import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";

interface NavBarProps {
  items: { name: string; icon: LucideIcon }[];
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

export function NavBar({ items, activeTab, setActiveTab }: NavBarProps) {
  return (
    <nav className="fixed top-0 w-full z-50 flex items-center justify-between px-6 h-16 bg-[#18181b]">
      <span className="text-xl font-bold text-slate-100 tracking-tighter">Kendall</span>

      <div className="flex items-center gap-2 bg-white/5 border border-white/10 backdrop-blur-lg p-1 rounded-full shadow-lg">
        {items.map(({ name, icon: Icon }) => (
          <a
            key={name}
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab(name);
            }}
            className={`relative text-sm font-semibold rounded-full transition-colors px-5 py-2 hover:text-white ${
              activeTab === name ? "text-white" : "text-gray-400"
            }`}
          >
            <span className="hidden md:inline text-white">{name}</span>
            <Icon size={18} strokeWidth={2.5} className="md:hidden" />
            {activeTab === name && (
              <motion.div
                layoutId="lamp"
                className="absolute inset-0 bg-[#191919] rounded-full -z-10"
                initial={false}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
              />
            )}
          </a>
        ))}
      </div>
    </nav>
  );
}
