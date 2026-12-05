/**
 * Google Analytics tracker body, ported from upstream template.php (the second
 * GA <script>). Layout.astro emits it with set:html because Astro does not
 * interpolate inside an is:inline script.
 */

/**
 * Returns the tracker script body for a GA code, or "" when no code is set.
 * JSON.stringify quotes and escapes the code as a JS string literal; "<" becomes
 * the six-character escape backslash-u003c, so a value can never close the
 * <script> element early.
 */
export function gaTrackerJs(code: string): string {
  if (!code) return "";
  const arg = JSON.stringify(String(code)).replace(/</g, "\\u003c");
  return `
        try {
        var pageTracker = _gat._getTracker(${arg});
        pageTracker._trackPageview();
        } catch(err) {}
      `;
}
