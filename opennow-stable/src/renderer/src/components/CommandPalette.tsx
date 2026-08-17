import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Search, Wifi, Cpu, Gauge, Globe, Mic, Keyboard, Monitor, Info, Heart, Users } from "lucide-react";
import { useTranslation } from "../i18n";

type SectionId = "account" | "stream" | "native-streamer" | "game" | "audio" | "input" | "interface" | "about" | "thanks" | "stream-health";

interface SectionEntry {
  id: SectionId;
  label: string;
  icon: React.ReactNode;
  keywords: string[];
}

interface CommandPaletteProps {
  onNavigate: (sectionId: SectionId) => void;
  onClose: () => void;
}

export function CommandPalette({ onNavigate, onClose }: CommandPaletteProps): React.ReactElement {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const sections = useMemo<SectionEntry[]>(() => [
    { id: "account", label: t("settings.navGroups.account"), icon: <Users size={15} />, keywords: ["account", "subscription", "storage", "login", "auth"] },
    { id: "stream", label: t("settings.sections.stream"), icon: <Wifi size={15} />, keywords: ["stream", "video", "codec", "resolution", "fps", "bitrate", "region", "proxy"] },
    { id: "native-streamer", label: t("settings.sections.nativeStreamer"), icon: <Cpu size={15} />, keywords: ["native", "streamer", "gstreamer", "backend", "gpu"] },
    { id: "stream-health", label: t("settings.navGroups.streamHealth"), icon: <Gauge size={15} />, keywords: ["health", "diagnostics", "stats", "history", "performance"] },
    { id: "game", label: t("settings.sections.game"), icon: <Globe size={15} />, keywords: ["game", "language", "settings", "launch"] },
    { id: "audio", label: t("settings.sections.audio"), icon: <Mic size={15} />, keywords: ["audio", "microphone", "sound", "mic", "wasapi"] },
    { id: "input", label: t("settings.sections.input"), icon: <Keyboard size={15} />, keywords: ["input", "mouse", "keyboard", "shortcut", "hotkey", "controller", "sensitivity"] },
    { id: "interface", label: t("settings.sections.interface"), icon: <Monitor size={15} />, keywords: ["interface", "ui", "theme", "language", "accent", "appearance"] },
    { id: "about", label: t("settings.sections.about"), icon: <Info size={15} />, keywords: ["about", "version", "update", "license"] },
    { id: "thanks", label: t("settings.sections.thanks"), icon: <Heart size={15} />, keywords: ["thanks", "credits", "contributors", "supporters"] },
  ], [t]);

  const results = useMemo(() => {
    if (!query.trim()) return sections;
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    return sections.filter((section) =>
      tokens.every((token) =>
        section.label.toLowerCase().includes(token) ||
        section.keywords.some((kw) => kw.includes(token))
      )
    );
  }, [query, sections]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const execute = useCallback((index: number) => {
    if (index >= 0 && index < results.length) {
      onNavigate(results[index].id);
    }
  }, [results, onNavigate]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, results.length - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        execute(selectedIndex);
        return;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, results.length, selectedIndex, execute]);

  useEffect(() => {
    const el = listRef.current?.children[selectedIndex] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  return (
    <div className="command-palette-overlay" onClick={onClose}>
      <div className="command-palette" onClick={(e) => e.stopPropagation()}>
        <div className="command-palette-input-wrap">
          <Search size={15} className="command-palette-search-icon" />
          <input
            ref={inputRef}
            type="text"
            className="command-palette-input"
            placeholder={t("settings.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd className="command-palette-hint">ESC</kbd>
        </div>
        <div ref={listRef} className="command-palette-results">
          {results.length === 0 ? (
            <div className="command-palette-empty">{t("commandPalette.noMatchingSections")}</div>
          ) : (
            results.map((section, index) => (
              <button
                key={section.id}
                type="button"
                className={`command-palette-item ${index === selectedIndex ? "selected" : ""}`}
                onClick={() => execute(index)}
                onMouseEnter={() => setSelectedIndex(index)}
              >
                <span className="command-palette-item-icon">{section.icon}</span>
                <span className="command-palette-item-label">{section.label}</span>
                <kbd className="command-palette-item-hint">enter</kbd>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
