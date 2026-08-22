import type { JSX } from "react";
import { RefreshCcw } from "lucide-react";
import type { Settings } from "@shared/gfn";
import { useTranslation } from "../../../i18n";
import { SettingRange } from "../SettingRange";
import { SIGNALING_RECOVERY_MAX_ATTEMPTS_LIMIT } from "../../../lib/streamSessionHelpers";

export interface SettingsAutoConnectSectionProps {
  settings: Settings;
  showAll: boolean;
  handleChange: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  handlePreview: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
}

export function SettingsAutoConnectSection({ settings, showAll, handleChange, handlePreview }: SettingsAutoConnectSectionProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className="settings-section">
      {showAll && <div className="settings-section-context">{t("settings.sections.autoConnect")}</div>}
      <div className="settings-section-header">
        <RefreshCcw />
        <h2>{t("settings.sections.autoConnect")}</h2>
      </div>

      <div className="settings-row settings-row--toggle">
        <div className="settings-row-top settings-row-top--compact">
          <label className="settings-label settings-label--wrap" htmlFor="settings-auto-session-enabled">
            <span className="settings-label-title">{t("settings.autoConnect.autoSessionEnabled")}</span>
          </label>
          <label className="settings-toggle">
            <input
              id="settings-auto-session-enabled"
              type="checkbox"
              checked={settings.autoSessionEnabled}
              onChange={(e) => handleChange("autoSessionEnabled", e.target.checked)}
            />
            <span className="settings-toggle-track" />
          </label>
        </div>
        <span className="settings-subtle-hint">{t("settings.autoConnect.autoSessionEnabledHint")}</span>
      </div>

      <div className="settings-row settings-row--toggle">
        <div className="settings-row-top settings-row-top--compact">
          <label className="settings-label settings-label--wrap" htmlFor="settings-auto-reconnect-enabled">
            <span className="settings-label-title">{t("settings.autoConnect.autoReconnectEnabled")}</span>
          </label>
          <label className="settings-toggle">
            <input
              id="settings-auto-reconnect-enabled"
              type="checkbox"
              checked={settings.autoReconnectEnabled}
              onChange={(e) => handleChange("autoReconnectEnabled", e.target.checked)}
            />
            <span className="settings-toggle-track" />
          </label>
        </div>
        <span className="settings-subtle-hint">{t("settings.autoConnect.autoReconnectEnabledHint")}</span>
      </div>

      <div className="settings-row">
        <div className="settings-row-top settings-row-top--compact">
          <span className="settings-label" id="settings-auto-reconnect-attempts-label">
            {t("settings.autoConnect.reconnectAttempts")}
          </span>
          <span className="settings-value-badge" aria-live="polite">
            {settings.autoReconnectMaxAttempts === 0
              ? t("settings.autoConnect.reconnectAttemptsOff")
              : t("settings.autoConnect.reconnectAttemptsValue", { count: settings.autoReconnectMaxAttempts })}
          </span>
        </div>
        <SettingRange
          id="settings-auto-reconnect-attempts"
          className="settings-slider"
          aria-labelledby="settings-auto-reconnect-attempts-label"
          min={0}
          max={SIGNALING_RECOVERY_MAX_ATTEMPTS_LIMIT}
          step={1}
          value={settings.autoReconnectMaxAttempts}
          onPreview={(value) => handlePreview("autoReconnectMaxAttempts", value)}
          onCommit={(value) => handleChange("autoReconnectMaxAttempts", value)}
        />
        <span className="settings-subtle-hint">{t("settings.autoConnect.reconnectAttemptsHint")}</span>
      </div>

      <p className="settings-subtle-hint settings-auto-connect-note">
        {t("settings.autoConnect.vietnamRuleNote")}
      </p>
    </section>
  );
}
