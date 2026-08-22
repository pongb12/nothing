import type { JSX, RefObject } from "react";
import type {
  FrameInterpolationSettings,
  MicrophoneMode,
  VideoShaderSettings,
} from "@shared/gfn";
import {
  DEFAULT_VIDEO_SHADER_SETTINGS,
  FRAME_INTERPOLATION_FACTOR_OPTIONS,
  FRAME_INTERPOLATION_QUALITY_OPTIONS,
} from "@shared/gfn";
import type { StreamDiagnosticsStore } from "../../../utils/streamDiagnosticsStore";
import { SidebarMicMutedBadge } from "../StreamEmptyStates";
import { useTranslation } from "../../../i18n";

const MICROPHONE_MODES = [
  { value: "disabled" as MicrophoneMode, labelKey: "stream.quickMenu.controls.mic.disabled", descriptionKey: "stream.quickMenu.controls.mic.disabledDescription" },
  { value: "push-to-talk" as MicrophoneMode, labelKey: "stream.quickMenu.controls.mic.pushToTalk", descriptionKey: "stream.quickMenu.controls.mic.pushToTalkDescription" },
  { value: "voice-activity" as MicrophoneMode, labelKey: "stream.quickMenu.controls.mic.voiceActivity", descriptionKey: "stream.quickMenu.controls.mic.voiceActivityDescription" },
];

const VIDEO_FILTER_CONTROLS = [
  { key: "sharpen", labelKey: "stream.quickMenu.controls.filters.sharpen", min: 0, max: 100, neutral: 0, format: (value: number) => `${value}%`, hintKey: "stream.quickMenu.controls.filters.sharpenHint" },
  { key: "saturation", labelKey: "stream.quickMenu.controls.filters.saturation", min: 0, max: 200, neutral: 100, format: (value: number) => `${value}%` },
  { key: "contrast", labelKey: "stream.quickMenu.controls.filters.contrast", min: 50, max: 150, neutral: 100, format: (value: number) => `${value}%` },
  { key: "brightness", labelKey: "stream.quickMenu.controls.filters.brightness", min: 50, max: 150, neutral: 100, format: (value: number) => `${value}%` },
  { key: "vibrance", labelKey: "stream.quickMenu.controls.filters.vibrance", min: 0, max: 100, neutral: 0, format: (value: number) => `${value}%`, hintKey: "stream.quickMenu.controls.filters.vibranceHint" },
  { key: "filmGrain", labelKey: "stream.quickMenu.controls.filters.filmGrain", min: 0, max: 100, neutral: 0, format: (value: number) => `${value}%` },
] as const;

interface StreamQuickMenuControlsPageProps {
  mouseSensitivity: number;
  onMouseSensitivityChange: (value: number) => void;
  mouseAcceleration: number;
  onMouseAccelerationChange: (value: number) => void;
  gstreamerEnabled: boolean;
  videoShader: VideoShaderSettings;
  onVideoShaderChange: (value: VideoShaderSettings) => void;
  frameInterpolation: FrameInterpolationSettings;
  onFrameInterpolationChange: (value: FrameInterpolationSettings) => void;
  microphoneMode: MicrophoneMode;
  onMicrophoneModeChange: (value: MicrophoneMode) => void;
  diagnosticsStore: StreamDiagnosticsStore;
  micTrack: MediaStreamTrack | null;
  micMeterRef: RefObject<HTMLCanvasElement | null>;
}

export function StreamQuickMenuControlsPage({
  mouseSensitivity,
  onMouseSensitivityChange,
  mouseAcceleration,
  onMouseAccelerationChange,
  gstreamerEnabled,
  videoShader,
  onVideoShaderChange,
  frameInterpolation,
  onFrameInterpolationChange,
  microphoneMode,
  onMicrophoneModeChange,
  diagnosticsStore,
  micTrack,
  micMeterRef,
}: StreamQuickMenuControlsPageProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="sidebar-page" role="tabpanel">
      <section className="sidebar-section">
        <div className="sidebar-section-header">
          <span>{t("stream.quickMenu.controls.mousePrefs")}</span>
          <span className="sidebar-section-sub">{t("stream.quickMenu.controls.mousePrefsHint")}</span>
        </div>
        <div className="sidebar-row sidebar-row--column">
          <div className="sidebar-row-top">
            <span className="sidebar-label">{t("stream.quickMenu.controls.mouseSensitivity")}</span>
            <span className="settings-value-badge">{mouseSensitivity.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            name="mouse-sensitivity"
            aria-label={t("stream.quickMenu.controls.mouseSensitivityAria")}
            className="settings-slider"
            min={0.1}
            max={4}
            step={0.01}
            value={mouseSensitivity}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next)) {
                onMouseSensitivityChange(Math.max(0.1, Math.min(4, next)));
              }
            }}
          />
          <span className="sidebar-hint">{t("stream.quickMenu.controls.mouseSensitivityHint")}</span>
        </div>
        <div className="sidebar-row sidebar-row--column">
          <div className="sidebar-row-top">
            <span className="sidebar-label">{t("stream.quickMenu.controls.mouseAccelerator")}</span>
            <span className="settings-value-badge">{Math.round(mouseAcceleration)}%</span>
          </div>
          <input
            type="range"
            name="mouse-acceleration"
            aria-label={t("stream.quickMenu.controls.mouseAcceleratorAria")}
            className="settings-slider"
            min={1}
            max={150}
            step={1}
            value={Math.round(mouseAcceleration)}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next)) {
                onMouseAccelerationChange(Math.max(1, Math.min(150, Math.round(next))));
              }
            }}
          />
          <span className="sidebar-hint">{t("stream.quickMenu.controls.mouseAcceleratorHint")}</span>
        </div>
      </section>
      <div className="sidebar-separator" aria-hidden="true" />
      <section className="sidebar-section">
        <div className="sidebar-section-header">
          <span>{t("stream.quickMenu.controls.frameInterpolation")}</span>
          <span className="sidebar-section-sub">{t("stream.quickMenu.controls.frameInterpolationHint")}</span>
        </div>
        {gstreamerEnabled ? (
          <span className="sidebar-hint">
            {t("stream.quickMenu.controls.frameInterpolationUnavailableNative")}
          </span>
        ) : (
          <>
            <div className="sidebar-row sidebar-row--aligned">
              <span className="sidebar-label">{t("stream.quickMenu.controls.enableInterpolation")}</span>
              <label className="sidebar-mini-toggle" title={t("stream.quickMenu.controls.enableInterpolationTitle")} tabIndex={0}>
                <input
                  type="checkbox"
                  name="enable-frame-interpolation"
                  checked={frameInterpolation.enabled}
                  aria-label={t("stream.quickMenu.controls.enableInterpolation")}
                  onChange={(event) => onFrameInterpolationChange({
                    ...frameInterpolation,
                    enabled: event.target.checked,
                  })}
                />
                <span className="sidebar-mini-toggle-track" />
              </label>
            </div>
            {frameInterpolation.enabled && (
              <>
                <div className="sidebar-row sidebar-row--column">
                  <div className="sidebar-row-top">
                    <span className="sidebar-label">{t("stream.quickMenu.controls.frameFactor")}</span>
                    <span className="settings-value-badge">{frameInterpolation.factor}×</span>
                  </div>
                  <div className="sidebar-chip-row" role="group" aria-label={t("stream.quickMenu.controls.frameFactor")}>
                    {FRAME_INTERPOLATION_FACTOR_OPTIONS.map((factor) => (
                      <button
                        key={factor}
                        type="button"
                        className={`sidebar-chip${frameInterpolation.factor === factor ? " sidebar-chip--active" : ""}`}
                        aria-pressed={frameInterpolation.factor === factor}
                        onClick={() => onFrameInterpolationChange({ ...frameInterpolation, factor })}
                      >
                        <span>{factor}×</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sidebar-row sidebar-row--column">
                  <div className="sidebar-row-top">
                    <span className="sidebar-label">{t("stream.quickMenu.controls.modelQuality")}</span>
                    <span className="settings-value-badge">{frameInterpolation.quality}p</span>
                  </div>
                  <div className="sidebar-chip-row" role="group" aria-label={t("stream.quickMenu.controls.modelQuality")}>
                    {FRAME_INTERPOLATION_QUALITY_OPTIONS.map((quality) => (
                      <button
                        key={quality}
                        type="button"
                        className={`sidebar-chip${frameInterpolation.quality === quality ? " sidebar-chip--active" : ""}`}
                        aria-pressed={frameInterpolation.quality === quality}
                        onClick={() => onFrameInterpolationChange({ ...frameInterpolation, quality })}
                      >
                        <span>{quality}p</span>
                      </button>
                    ))}
                  </div>
                  <span className="sidebar-hint">
                    {t("stream.quickMenu.controls.interpolationQualityHint")}
                  </span>
                </div>
              </>
            )}
          </>
        )}
      </section>
      <div className="sidebar-separator" aria-hidden="true" />
      <section className="sidebar-section">
        <div className="sidebar-section-header">
          <span>{t("stream.quickMenu.controls.videoFilters")}</span>
          <span className="sidebar-section-sub">{t("stream.quickMenu.controls.videoFiltersHint")}</span>
        </div>
        {gstreamerEnabled ? (
          <span className="sidebar-hint">{t("stream.quickMenu.controls.filtersUnavailableNative")}</span>
        ) : (
          <>
            <div className="sidebar-row sidebar-row--aligned">
              <span className="sidebar-label">{t("stream.quickMenu.controls.enableFilters")}</span>
              <label className="sidebar-mini-toggle" title={t("stream.quickMenu.controls.enableFiltersTitle")} tabIndex={0}>
                <input
                  type="checkbox"
                  name="enable-video-filters"
                  checked={videoShader.enabled}
                  aria-label={t("stream.quickMenu.controls.enableFiltersAria")}
                  onChange={(event) => onVideoShaderChange({ ...videoShader, enabled: event.target.checked })}
                />
                <span className="sidebar-mini-toggle-track" />
              </label>
            </div>
            {videoShader.enabled && (
              <>
                {VIDEO_FILTER_CONTROLS.map((control) => {
                  const label = t(control.labelKey);
                  return (
                  <div key={control.key} className="sidebar-row sidebar-row--column">
                    <div className="sidebar-row-top">
                      <span className="sidebar-label">{label}</span>
                      <span className="settings-value-badge">{control.format(videoShader[control.key])}</span>
                    </div>
                    <input
                      type="range"
                      name={`video-filter-${control.key}`}
                      aria-label={t("stream.quickMenu.controls.filterAria", { label })}
                      className="settings-slider"
                      min={control.min}
                      max={control.max}
                      step={1}
                      value={videoShader[control.key]}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        if (Number.isFinite(next)) {
                          onVideoShaderChange({
                            ...videoShader,
                            [control.key]: Math.max(control.min, Math.min(control.max, Math.round(next))),
                          });
                        }
                      }}
                      onDoubleClick={() => onVideoShaderChange({ ...videoShader, [control.key]: control.neutral })}
                    />
                    {"hintKey" in control && control.hintKey && <span className="sidebar-hint">{t(control.hintKey)}</span>}
                  </div>
                  );
                })}
                <div className="sidebar-row sidebar-row--aligned">
                  <span className="sidebar-label">{t("stream.quickMenu.controls.resetFilters")}</span>
                  <button
                    type="button"
                    className="sidebar-button"
                    onClick={() => onVideoShaderChange({ ...DEFAULT_VIDEO_SHADER_SETTINGS, enabled: true })}
                  >
                    <span>{t("stream.quickMenu.controls.reset")}</span>
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </section>
      <div className="sidebar-separator" aria-hidden="true" />
      <section className="sidebar-section">
        <div className="sidebar-section-header">
          <span>{t("stream.quickMenu.controls.audio")}</span>
          <span className="sidebar-section-sub">{t("stream.quickMenu.controls.audioHint")}</span>
        </div>
        <div className="sidebar-row sidebar-row--column">
          <div className="sidebar-row-top">
            <span className="sidebar-label">{t("stream.quickMenu.controls.microphoneMode")}</span>
            <span className="settings-value-badge">
              {MICROPHONE_MODES.find((option) => option.value === microphoneMode)
                ? t(MICROPHONE_MODES.find((option) => option.value === microphoneMode)!.labelKey)
                : microphoneMode}
            </span>
          </div>
          <div className="sidebar-chip-row">
            {MICROPHONE_MODES.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`sidebar-chip${microphoneMode === option.value ? " sidebar-chip--active" : ""}`}
                onClick={() => onMicrophoneModeChange(option.value)}
              >
                <span>{t(option.labelKey)}</span>
              </button>
            ))}
          </div>
          <span className="sidebar-hint">
            {MICROPHONE_MODES.find((option) => option.value === microphoneMode)
              ? t(MICROPHONE_MODES.find((option) => option.value === microphoneMode)!.descriptionKey)
              : ""}
          </span>
        </div>
        {microphoneMode !== "disabled" && (
          <div className="sidebar-row sidebar-row--column">
            <div className="sidebar-row-top">
              <span className="sidebar-label">{t("stream.quickMenu.controls.sendLevel")}</span>
              <SidebarMicMutedBadge diagnosticsStore={diagnosticsStore} micTrack={micTrack} />
            </div>
            <canvas
              ref={micMeterRef}
              className="mic-meter-canvas"
              aria-label={t("stream.quickMenu.controls.micMeterAria")}
            />
            {!micTrack && <span className="sidebar-hint">{t("stream.quickMenu.controls.micNotActive")}</span>}
          </div>
        )}
      </section>
    </div>
  );
}
