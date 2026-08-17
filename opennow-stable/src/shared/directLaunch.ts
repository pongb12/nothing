export interface DirectLaunchArgs {
  appId?: string;
  title?: string;
  region?: string;
  codec?: string;
}

const APP_ID_FLAGS = new Set(["--launch-app-id", "--app-id"]);
const TITLE_FLAGS = new Set(["--launch-title", "--launch-game", "--game-title", "--game"]);
const REGION_FLAGS = new Set(["--region", "--server-region"]);
const CODEC_FLAGS = new Set(["--codec", "--prefer-codec"]);

function normalizeFlagValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (
    (trimmed.startsWith("\"") && trimmed.endsWith("\"")) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    const unquoted = trimmed.slice(1, -1).trim();
    return unquoted || undefined;
  }
  return trimmed;
}

function readFlagValue(args: readonly string[], index: number, inlineValue?: string): string | undefined {
  const normalizedInline = normalizeFlagValue(inlineValue);
  if (normalizedInline) return normalizedInline;

  const next = args[index + 1];
  if (!next || next.startsWith("--")) return undefined;
  return normalizeFlagValue(next);
}

function splitFlag(arg: string): { flag: string; inlineValue?: string } {
  const separatorIndex = arg.indexOf("=");
  if (separatorIndex === -1) {
    return { flag: arg };
  }
  return {
    flag: arg.slice(0, separatorIndex),
    inlineValue: arg.slice(separatorIndex + 1),
  };
}

export function parseDirectLaunchArgs(argv: readonly string[]): DirectLaunchArgs | null {
  let appId: string | undefined;
  let title: string | undefined;
  let region: string | undefined;
  let codec: string | undefined;

  for (let index = 0; index < argv.length; index++) {
    const { flag, inlineValue } = splitFlag(argv[index] ?? "");
    if (APP_ID_FLAGS.has(flag)) {
      const value = readFlagValue(argv, index, inlineValue);
      if (value && /^\d+$/.test(value)) {
        appId = value;
      }
      continue;
    }

    if (TITLE_FLAGS.has(flag)) {
      const value = readFlagValue(argv, index, inlineValue);
      if (value) {
        title = value;
      }
      continue;
    }

    if (REGION_FLAGS.has(flag)) {
      const value = readFlagValue(argv, index, inlineValue);
      if (value) {
        region = value;
      }
    }

    if (CODEC_FLAGS.has(flag)) {
      const value = readFlagValue(argv, index, inlineValue);
      if (value) {
        const upper = value.toUpperCase();
        if (upper === "H264" || upper === "H265" || upper === "AV1") {
          codec = upper;
        }
      }
    }
  }

  if (!appId && !title) return null;
  return { appId, title, region, codec };
}

interface OpenNowProtocolArgs {
  gameId?: string;
  appId?: string;
  title?: string;
  region?: string;
  codec?: string;
}

const CODEC_VALUES = new Set(["h264", "h265", "av1"]);

export function parseOpenNowProtocolUrl(url: string): OpenNowProtocolArgs | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "opennow:") return null;

    const hostname = parsed.hostname;
    const pathSegments = parsed.pathname.replace(/^\/+/, "").split("/").filter(Boolean);

    const args: OpenNowProtocolArgs = {};

    if (hostname === "launch" || hostname === "play") {
      if (pathSegments.length > 0) {
        const first = pathSegments[0];
        if (/^\d+$/.test(first)) {
          args.appId = first;
        } else {
          args.gameId = first;
        }
      }
      if (pathSegments.length > 1) args.title = decodeURIComponent(pathSegments[1]);
    }

    const regionParam = parsed.searchParams.get("region");
    if (regionParam) args.region = regionParam;

    const codecParam = parsed.searchParams.get("codec")?.toLowerCase();
    if (codecParam && CODEC_VALUES.has(codecParam)) {
      args.codec = codecParam.toUpperCase();
    }

    const titleParam = parsed.searchParams.get("title");
    if (titleParam && !args.title) args.title = decodeURIComponent(titleParam);

    const appIdParam = parsed.searchParams.get("appId");
    if (appIdParam && /^\d+$/.test(appIdParam) && !args.appId) args.appId = appIdParam;

    return Object.keys(args).length > 0 ? args : null;
  } catch {
    return null;
  }
}
