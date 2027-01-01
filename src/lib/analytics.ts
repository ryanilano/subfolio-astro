import { siteConfig } from "./site.ts";

/**
 * Address of Google's tag script for a G- ID, or null for no script. Google shut
 * down Universal Analytics, so a UA- code only gets a warning.
 */
export function googleTagSrc(code: string): string | null {
  if (!code) return null;
  if (/^UA-/i.test(code)) {
    console.warn(
      `[analytics] google_analytics_code ${JSON.stringify(code)}: Google shut down Universal Analytics, ` +
        `so no analytics script was added. Use a Google Analytics 4 ID, which starts with "G-".`,
    );
    return null;
  }
  return `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(code)}`;
}

/** Worked out once here, not in Layout.astro, which would warn on every page. */
export const googleTag = googleTagSrc(siteConfig.google_analytics_code);
