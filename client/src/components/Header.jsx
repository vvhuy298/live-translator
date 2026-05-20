import { Languages, Moon, Sun } from "lucide-react";
import StatusBar from "./StatusBar";
import { useTheme } from "../hooks/useTheme";
import { useI18n } from "../i18n/I18nContext";

export default function Header() {
  const [theme, toggleTheme] = useTheme();
  const { t } = useI18n();

  return (
    <header className="flex justify-between items-center pb-3 border-b border-gray-200/60 dark:border-indigo-500/10">
      <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-600/20 bg-red-600/10 text-red-600 dark:border-red-500/25 dark:bg-red-500/15 dark:text-red-400">
          <Languages size={17} strokeWidth={2.1} />
        </span>
        <span>
          Live Translator
        </span>
      </h1>
      <div className="flex items-center gap-2.5">
        <StatusBar />
        <button
          className="bg-transparent border-none cursor-pointer p-2 rounded-xl transition-all duration-200 hover:bg-gray-100/80 dark:hover:bg-white/5 hover:shadow-sm leading-none text-gray-500 dark:text-gray-400"
          onClick={toggleTheme}
          title={t("toggleTheme")}
          aria-label={t("toggleTheme")}
        >
          {theme === "dark" ? <Sun size={18} strokeWidth={2} /> : <Moon size={18} strokeWidth={2} />}
        </button>
      </div>
    </header>
  );
}
