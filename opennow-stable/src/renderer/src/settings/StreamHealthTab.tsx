import { useState, useEffect, useCallback } from "react";
import type { JSX } from "react";
import { Gauge, Clock, Wifi, Film, Monitor, Zap } from "lucide-react";
import type { SessionHealthEntry } from "@shared/gfn";
import { t } from "../i18n";
export function StreamHealthTab(): JSX.Element {
  const [entries, setEntries] = useState<SessionHealthEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.openNow.listSessionHealth();
      setEntries(data.reverse());
    } catch (err) {
      setError(t("settings.streamHealth.loadFailed"));
      console.error("[StreamHealthTab] Failed to load:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function formatDuration(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (minutes > 0) {
      return `${minutes}m ${seconds}s`;
    }
    return `${seconds}s`;
  }

  function formatDate(ts: number): string {
    return new Date(ts).toLocaleString();
  }

  function pingQuality(avgMs: number): string {
    if (avgMs <= 0) return "var(--ink-muted)";
    if (avgMs < 30) return "var(--success)";
    if (avgMs < 60) return "var(--warning)";
    return "var(--error)";
  }

  function lossQuality(pct: number): string {
    if (pct <= 0.15) return "var(--success)";
    if (pct < 1) return "var(--warning)";
    return "var(--error)";
  }

  return (
    <section className="settings-section">
      <div className="settings-section-header">
        <Gauge size={18} />
        <div>
          <h2>{t("settings.streamHealth.title")}</h2>
          <p className="settings-section-subtitle">{t("settings.streamHealth.subtitle")}</p>
        </div>
      </div>

      {loading && (
        <div className="settings-thanks-state">
          <span>{t("settings.streamHealth.loading")}</span>
        </div>
      )}

      {error && (
        <div className="settings-row">
          <span className="settings-hint settings-hint--error">{error}</span>
        </div>
      )}

      {!loading && !error && entries.length === 0 && (
        <div className="settings-thanks-state settings-thanks-state--muted">
          <span>{t("settings.streamHealth.empty")}</span>
        </div>
      )}

      {!loading && entries.length > 0 && (
        <div className="settings-rows">
          {entries.map((entry) => (
            <div key={entry.id} className="settings-row settings-row--column" style={{ borderBottom: "1px solid var(--border)", paddingBottom: 12, marginBottom: 12 }}>
              <div className="settings-row-top" style={{ marginBottom: 6 }}>
                <span className="settings-label" style={{ fontWeight: 600 }}>
                  {entry.gameTitle}
                </span>
                <span className="settings-value-badge">{formatDate(entry.startedAt)}</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", fontSize: "0.85em" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Clock size={12} /> {t("settings.streamHealth.duration")}: <strong>{formatDuration(entry.durationMs)}</strong>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Wifi size={12} />
                  {t("settings.streamHealth.ping")}: <strong style={{ color: pingQuality(entry.avgPingMs) }}>
                    {entry.avgPingMs.toFixed(0)}ms
                  </strong>
                  <span style={{ color: "var(--ink-muted)" }}>
                    ({t("settings.streamHealth.maxValue", { value: `${entry.maxPingMs.toFixed(0)}ms` })})
                  </span>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {t("settings.streamHealth.jitter")}: <strong>{entry.avgJitterMs.toFixed(1)}ms</strong>
                  <span style={{ color: "var(--ink-muted)" }}>
                    ({t("settings.streamHealth.maxValue", { value: `${entry.maxJitterMs.toFixed(1)}ms` })})
                  </span>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  {t("settings.streamHealth.loss")}: <strong style={{ color: lossQuality(entry.packetLossPercent) }}>
                    {entry.packetLossPercent.toFixed(2)}%
                  </strong>
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Film size={12} /> {entry.codec}
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Monitor size={12} /> {entry.resolution}
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Zap size={12} /> FPS: {entry.fps}
                  <span style={{ color: "var(--ink-muted)" }}>
                    ({entry.minFps}-{entry.maxFps})
                  </span>
                </span>
                {entry.resolutionChanges > 0 && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    {t("settings.streamHealth.resolutionChanges")}: <strong>{entry.resolutionChanges}</strong>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
