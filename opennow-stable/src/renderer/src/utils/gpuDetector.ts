export type GpuVendor = "nvidia" | "amd" | "intel-arc" | "intel-igpu" | "apple" | "unknown";

export function detectGpuVendor(): GpuVendor {
  const raw = probeRawGpuString();
  if (!raw) return "unknown";

  const lower = raw.toLowerCase();

  const isNvidia = /nvidia/i.test(lower);
  const isAmd = /amd/i.test(lower) || /radeon/i.test(lower) || /advanced micro devices/i.test(lower);
  const isIntel = /intel/i.test(lower);
  const isApple = /apple/i.test(lower);

  if (isNvidia) return "nvidia";
  if (isAmd) return "amd";
  if (isIntel) {
    if (/arc/i.test(lower) || /xe\b/i.test(lower)) return "intel-arc";
    return "intel-igpu";
  }
  if (isApple) return "apple";

  return "unknown";
}

function probeRawGpuString(): string | null {
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2") ??
      (canvas.getContext("webgl") as WebGLRenderingContext | null);
    if (!gl) return null;

    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) return null;

    const renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    if (renderer && typeof renderer === "string" && renderer.length > 0) {
      return renderer;
    }

    const vendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL);
    if (vendor && typeof vendor === "string" && vendor.length > 0) {
      return vendor;
    }

    return null;
  } catch {
    return null;
  }
}