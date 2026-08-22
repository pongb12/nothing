import enTranslations from "../../../../locales/en.json";
import viTranslations from "../../../../locales/vi.json";

type TranslationLeaf = string;
type TranslationTree = { [key: string]: TranslationLeaf | TranslationTree };
type TranslationValues = Record<string, string | number>;

const FALLBACK_LOCALE = "en";

const LOCALE_TREES: Record<string, TranslationTree> = {
  en: enTranslations as TranslationTree,
  vi: viTranslations as TranslationTree,
};

export function normalizeMainLocale(locale?: string | null): string {
  const normalized = locale?.trim().toLowerCase() ?? "";
  if (normalized.startsWith("vi")) return "vi";
  if (normalized.startsWith("en")) return "en";
  return FALLBACK_LOCALE;
}

function readNestedValue(tree: TranslationTree, key: string): TranslationLeaf | null {
  let current: TranslationLeaf | TranslationTree | undefined = tree;
  for (const segment of key.split(".")) {
    if (!current || typeof current !== "object") return null;
    current = current[segment];
  }
  return typeof current === "string" ? current : null;
}

function interpolate(template: string, values: TranslationValues): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, token: string) => {
    const value = values[token];
    return value === undefined || value === null ? match : String(value);
  });
}

export type MainTranslate = (key: string, values?: TranslationValues) => string;

/**
 * Create a translate function for a locale inside the main process.
 * Unknown locales and missing keys fall back to the English tree, then to the
 * key itself so callers never render an empty dialog string.
 */
export function createMainTranslator(locale?: string | null): MainTranslate {
  const primary = LOCALE_TREES[normalizeMainLocale(locale)] ?? LOCALE_TREES[FALLBACK_LOCALE];
  const fallback = LOCALE_TREES[FALLBACK_LOCALE];

  return (key, values) => {
    const template =
      readNestedValue(primary, key) ??
      readNestedValue(fallback, key);
    if (!template) {
      console.warn(`[i18n] Missing main-process translation key "${key}".`);
      return key;
    }
    return values ? interpolate(template, values) : template;
  };
}
