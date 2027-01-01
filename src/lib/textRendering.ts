/**
 * The text renderer setting, `SUBFOLIO_TEXT_RENDERING`, read and checked in one
 * place for the loader (config time) and the page route (render time). Case and
 * surrounding spaces don't matter; unset or empty means markdown. Anything else
 * stops the build, so a typo can't render every text file as plain text.
 */
import type { Renderer } from "./renderText.ts";

const RENDERERS: readonly Renderer[] = ["none", "textile", "markdown"];

export function parseRenderer(value = ""): Renderer {
  const wanted = value.trim().toLowerCase() || "markdown";
  const renderer = RENDERERS.find((r) => r === wanted);
  if (renderer) return renderer;
  throw new Error(
    `SUBFOLIO_TEXT_RENDERING=${JSON.stringify(value)} is not a text renderer. ` +
      `Use one of: ${RENDERERS.join(", ")} (unset or empty means markdown).`,
  );
}

/** The renderer for this build, from the environment. */
export const textRenderer = parseRenderer(process.env.SUBFOLIO_TEXT_RENDERING);
