import { useStreamDiagnosticsSelector } from "../utils/streamDiagnosticsStore";
import type { StreamDiagnosticsStore } from "../utils/streamDiagnosticsStore";

interface StreamStatusStripProps {
  diagnosticsStore: StreamDiagnosticsStore;
  serverRegion?: string;
  gstreamerEnabled: boolean;
  sessionProxyUrl?: string;
  isConnecting: boolean;
}

export function StreamStatusStrip({
  diagnosticsStore,
  serverRegion,
  gstreamerEnabled,
  sessionProxyUrl,
  isConnecting,
}: StreamStatusStripProps): React.ReactElement | null {
  const codec = useStreamDiagnosticsSelector(diagnosticsStore, (s) => s.codec);
  const gpuType = useStreamDiagnosticsSelector(diagnosticsStore, (s) => s.gpuType);

  if (isConnecting) return null;

  const chips: Array<{ label: string; color: string }> = [];

  if (serverRegion) {
    chips.push({ label: serverRegion, color: "var(--text-muted, #94a3b8)" });
  }

  if (codec) {
    chips.push({ label: codec.toUpperCase(), color: "#60a5fa" });
  }

  chips.push({
    label: gstreamerEnabled ? "Native" : "WebRTC",
    color: gstreamerEnabled ? "#76b900" : "#f59e0b",
  });

  if (sessionProxyUrl) {
    chips.push({ label: "Proxy", color: "#a78bfa" });
  }

  if (gpuType) {
    chips.push({ label: gpuType, color: "#94a3b8" });
  }

  return (
    <div className="sv-status-strip">
      {chips.map((chip, i) => (
        <span
          key={i}
          className="sv-status-chip"
          style={{ "--chip-color": chip.color } as React.CSSProperties}
        >
          {chip.label}
        </span>
      ))}
    </div>
  );
}
