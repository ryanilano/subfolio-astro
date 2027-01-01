/**
 * Text bodies to HTML: ports `format::get_rendered_text()` from the PHP engine
 * (`engine/application/helpers/MY_format.php`). Used by the `.txt` detail view
 * and by position text embeds. Engines and policy: docs/spec/SPEC-config.md 2a.
 */
import type { Element, ElementContent, Root, Text } from "hast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkSmartypants from "remark-smartypants";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import textile from "textile-js";

export type Renderer = "none" | "textile" | "markdown";

// Raw HTML passes through: these are the site author's own files, trusted as in the PHP app.
const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkSmartypants)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeStringify);

/** Escaped text, blank lines as paragraphs, bare http(s) URLs linked. */
function renderPlain(raw: string): string {
  const body = raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replace(/\bhttps?:\/\/[^\s<]+[^\s<.,!?)]/g, '<a href="$&" target="_blank">$&</a>')
    .replace(/\n{2,}/g, "</p>\n<p>")
    .replace(/\n/g, "<br>\n");
  return `<p>${body}</p>`;
}

// --- Textile ------------------------------------------------------------------

/**
 * What the PHP rules may do to a text: everything, no links (inside a link), or
 * nothing (code and raw text). An element not listed keeps its parent's.
 */
type Place = "prose" | "unlinked" | "literal";

const PLACE_INSIDE = new Map<string, Place>([
  ["a", "unlinked"],
  ["kbd", "unlinked"],
  ["samp", "unlinked"],
  ["pre", "literal"],
  ["code", "literal"],
  ["script", "literal"],
  ["style", "literal"],
  ["textarea", "literal"],
]);

/** One Unicode word character, as PHP-Textile's `$wrd` snippet matches it. */
const WRD = "[\\p{L}\\p{M}\\p{N}\\p{Pc}]";

/**
 * Typography: upstream's PHP-Textile 2.5.1 glyph table (`vendor/classTextile.php`
 * prepGlyphs()) is the target. textile-js already matches it for ` - ` → en dash,
 * `...` → ellipsis, (c) (r) (tm), curly quotes and most apostrophes. These rules
 * cover where textile-js differs. They run on text nodes after textile-js,
 * outside code and <pre> (PHP-Textile shelves those before glyphs).
 */
const PHP_GLYPH_GAPS: [RegExp, string][] = [
  // Em dash: PHP converts every `--` (/--/); textile-js only between words or spaces.
  [/--/g, "—"],
  // Primes: textile-js turns 5' and 6'2" into ′ and ″; PHP has no prime rule, so
  // its closing-quote and apostrophe rules give ’ and ”.
  [/(\d)′/g, "$1’"],
  [/(\d)″/g, "$1”"],
  // "Back in '88", "the '90s": an apostrophe, not an opening quote.
  // PHP: /(\s)'(\d+$wrd?)\b(?![.]?[$wrd]*?')/ → $1&#8217;$2
  [new RegExp(`(\\s)‘(\\d+${WRD}?)(?!${WRD})(?!\\.?${WRD}*?’)`, "gu"), "$1’$2"],
  // Apostrophe after a closing paren, "(Subfolio)'s". PHP: /($wrd|\))'($wrd)/
  [new RegExp(`\\)‘(${WRD})`, "gu"), ")’$1"],
  // Dimension sign with a capital X ("3 X 4"); textile-js only converts lowercase x.
  // PHP: /([0-9]+[\])]?['"]? ?)[xX]( ?[\[(]?)(?=[+-]?[0-9]*\.?[0-9]+)/
  [/(\d+[\])]?['"’”]? ?)X( ?[[(]?)(?=[+-]?\d*\.?\d+)/g, "$1×$2"],
  // Trademark in mixed case, "(Tm)". PHP: /(\b ?|\s|^)[([]TM[])]/i
  [/(\b ?|\s|^)[([]tm[\])]/gi, "$1™"],
  // Fractions, degrees, plus-minus: textile-js converts only the first of each
  // in a run of text; PHP converts every one, with ( ) or [ ].
  [/[([]1\/4[\])]/g, "¼"],
  [/[([]1\/2[\])]/g, "½"],
  [/[([]3\/4[\])]/g, "¾"],
  [/[([]o[\])]/g, "°"],
  [/[([]\+\/-[\])]/g, "±"],
];

/**
 * A bare URL in body text. Same schemes as upstream `text::auto_link_urls`
 * (http/https/ftp/ftps). The last character can't be closing punctuation, a
 * quote, or a Textile phrase marker, so "see http://x.com." links
 * `http://x.com` and `*http://x.com*` stays bold. One group, so split() keeps it.
 */
const BARE_URL = /(\b(?:https?|ftps?):\/\/[^\s<>"“”‘’]*[^\s<>"“”‘’'.,;:!?)\]*_@+^~%=|-])/;

/**
 * A bare URL Textile doesn't own. Skipped when it follows `:` (the target of
 * `"text":url` or `!img!:url`), `!` / `!<` / `!>` / `!=` (an `!image!` source),
 * `)` `}` `]` (an image after attribute modifiers, or a `[alias]url` link
 * definition), or `=` (an unquoted HTML attribute).
 */
const PROTECTED_URL = new RegExp(`(?<![:!=)}\\]]|![<>=])${BARE_URL.source}`, "g");

/** `->` that isn't the end of an HTML comment. textile-js makes it →; PHP doesn't. */
const ARROW = /(?<!-)->/g;

/**
 * Stands in for text set aside from textile-js: an index into the set-aside
 * pieces, between two Private Use Area characters no textile-js rule matches.
 */
const TOKEN = /\uE000(\d+)\uE001/g;
const token = (index: number | string): string => `\uE000${index}\uE001`;

/**
 * HTML5 block elements textile-js 2.1.1 doesn't know. Its `allowedBlocktags`
 * stops at the HTML4 set (p, div, pre, blockquote, ul, ol, ...), so a block
 * that opens with `<header>` is treated as a paragraph: the tag is escaped to
 * text and the blank lines inside it split it into `<p>`s.
 */
const HTML5_BLOCKS = ["article", "aside", "figcaption", "figure", "footer", "header", "hgroup", "main", "nav", "section"];

/** Textile's block signatures and attribute modifiers (textile-js re_ext.js). */
const TX_BLOCKS = "(?:b[qc]|div|notextile|pre|h[1-6]|fn\\d+|p|###)";
const TX_ATTR = "(?:\\([^)]+\\)|\\{[^}]+\\}|\\[[^[\\]]+\\]|<>|<|>|=|[()]+)*";

/** Start of a Textile block: start of the text, or after a blank line (LF or CRLF). */
const AT_BLOCK = "(?<=^|\\r?\\n[ \\t]*\\r?\\n)";

/** Literal regions an HTML5 tag inside must not be counted in: comments, pre, code, notextile. */
const LITERAL_HTML = "<!--[\\s\\S]*?-->|<(?:pre|code|notextile)(?=[\\s>])[^>]*>[\\s\\S]*?<\\/(?:pre|code|notextile)\\s*>";

/**
 * One scan of the source. In order of the alternatives, each skipped whole so a
 * tag inside is left alone: an HTML comment or a `<pre>` / `<code>` /
 * `<notextile>` element; an extended Textile block (`bc..`, `pre..`, `bq..`
 * and the rest), which runs across blank lines to the next block signature.
 * Last, the one we act on: an HTML5 block opening tag at the start of a Textile
 * block, leading spaces allowed. An HTML5 tag in the middle of a paragraph is
 * not a block and is left to textile-js.
 */
const HTML5_BLOCK_START = new RegExp(
  LITERAL_HTML +
    `|${AT_BLOCK}${TX_BLOCKS}${TX_ATTR}\\.\\.(?:\\s|(?=:))[\\s\\S]*?(?=\\r?\\n+${TX_BLOCKS}${TX_ATTR}\\.|$)` +
    `|${AT_BLOCK}[ \\t]*<(?<tag>${HTML5_BLOCKS.join("|")})(?=[\\s/>])[^>]*>`,
  "gi",
);

/**
 * The element that opens at `start` (after any indent), up to its matching close
 * tag, counting nested tags of the same name. `<section />` counts as an opener,
 * as browsers parse it. "" when it never closes, and "" when a `<pre>`, `<code>`
 * or `<notextile>` inside is still open at our close tag: wrapped in
 * `<notextile>`, that open tag makes textile-js drop everything after it.
 */
function elementAt(source: string, tag: string, start: number): string {
  const closes = `<\\/${tag}(?=[\\s>])`;
  // A literal region closes with its own name (`<pre>a</code>` is not closed) and
  // before our close tag. It is tried first, so `open` only matches one that doesn't.
  const literal =
    "<!--[\\s\\S]*?-->|" +
    `<(pre|code|notextile)(?=[\\s>])(?:(?!${closes})[^>])*>(?:(?!${closes})[\\s\\S])*?<\\/\\1\\s*>`;
  const tags = new RegExp(
    `${literal}|(?<open><(?:pre|code|notextile)(?=[\\s>]))|<(?<close>\\/?)${tag}(?=[\\s/>])[^>]*>`,
    "gi",
  );
  const rest = source.slice(start);
  let depth = 0;
  for (const match of rest.matchAll(tags)) {
    const { open, close } = match.groups ?? {};
    if (open) return "";
    if (close === undefined) continue; // a literal region
    depth += close ? -1 : 1;
    if (depth === 0) return rest.slice(0, match.index + match[0].length);
  }
  return "";
}

/** How often "notextile" appears, any case. More in the output than in the input means a wrapper leaked. */
const countNotextile = (s: string): number => s.match(/notextile/gi)?.length ?? 0;

/**
 * True for a block that needs the wrapper and survives it. A block on one line
 * doesn't need it: textile-js renders that as HTML, with Textile inside.
 * textile-js reads a `<notextile>` block until every tag opened inside it is
 * closed (its void-tag list is short), so an open `<p>`, `<li>` or `<span>`, a
 * `<source>`, or a self-closed `<code/>` makes it swallow the rest of the file.
 * textile-js itself is the judge here: does the paragraph after the block render?
 */
function wrapsCleanly(block: string): boolean {
  if (!/[\r\n]/.test(block) || /<\/?notextile/i.test(block)) return false;
  const after = "zqxwrapsentinel";
  try {
    const html = textile(`<notextile>${block}</notextile>\n\n${after}`);
    return html.trimEnd().endsWith(`<p>${after}</p>`) && countNotextile(html) <= countNotextile(block);
  } catch {
    return false; // left unwrapped, as any other block textile-js can't take
  }
}

/**
 * Wrap each top-level HTML5 block in `<notextile>` so textile-js passes it
 * through as written. Textile markup inside the block is not applied, which
 * matches how the PHP engine's archive pages show these blocks. Renaming the
 * tags to `div` instead (textile-js does parse Textile inside a `<div>`) would
 * not work: a `<div>` nested inside then closes the renamed outer block early
 * in textile-js's phrase pass.
 */
function wrapHtml5Blocks(source: string): string {
  let out = "";
  let done = 0;
  HTML5_BLOCK_START.lastIndex = 0;
  for (let m = HTML5_BLOCK_START.exec(source); m; m = HTML5_BLOCK_START.exec(source)) {
    const tag = m.groups?.tag;
    const block = tag ? elementAt(source, tag, m.index) : "";
    if (!wrapsCleanly(block)) continue;
    // The indent goes inside the wrapper: textile-js only sees <notextile> at the
    // start of a line, and only as a block when nothing follows it on its line.
    out += `${source.slice(done, m.index)}<notextile>${block}</notextile>`;
    done = m.index + block.length;
    if (!/^[ \t]*(?:\r?\n|$)/.test(source.slice(done))) out += "\n";
    HTML5_BLOCK_START.lastIndex = done;
  }
  return out + source.slice(done);
}

/**
 * textile-js, with HTML5 blocks wrapped. A wrapper it didn't take as a block
 * (one that landed inside a bc.. or <pre> block, say) shows up in the page as
 * text; then render without wrappers. Compared with that render, so the word
 * in the author's own text doesn't count.
 */
function textileToHtml(source: string): string {
  const wrapped = textile(wrapHtml5Blocks(source));
  if (countNotextile(wrapped) === 0) return wrapped;
  const plain = textile(source);
  return countNotextile(wrapped) > countNotextile(plain) ? plain : wrapped;
}

const textNode = (value: string): Text => ({ type: "text", value });

const linkNode = (url: string): Element => ({
  type: "element",
  tagName: "a",
  properties: { href: url, target: "_blank" },
  children: [textNode(url)],
});

/** Put the set-aside text back into an attribute value or a comment. */
function restore(value: string, pieces: string[]): string {
  return value.replace(TOKEN, (found, index: string) => pieces[Number(index)] ?? found);
}

type Property = Element["properties"][string];

function restoreProperty(value: Property, pieces: string[]): Property {
  if (typeof value === "string") return restore(value, pieces);
  return Array.isArray(value) ? value.map((v) => (typeof v === "string" ? restore(v, pieces) : v)) : value;
}

/**
 * One text node as nodes. Set-aside text goes back as typed, URLs as links where
 * links are allowed. The text between gets the PHP glyph rules, then links for
 * any URL that wasn't set aside. The odd parts of a split() are the matches.
 */
function finishText(value: string, pieces: string[], place: Place): ElementContent[] {
  const node = (part: string) => (place === "prose" && BARE_URL.test(part) ? linkNode(part) : textNode(part));
  return value.split(TOKEN).flatMap((part, i) => {
    if (i % 2 === 1) return node(pieces[Number(part)] ?? token(part));
    if (place === "literal") return textNode(part);
    return PHP_GLYPH_GAPS.reduce((text, [from, to]) => text.replace(from, to), part).split(BARE_URL).map(node);
  });
}

/** textile-js's tree with the set-aside text put back and the PHP rules applied. */
function finish(nodes: ElementContent[], pieces: string[], place: Place): ElementContent[] {
  return nodes.flatMap((node): ElementContent | ElementContent[] => {
    switch (node.type) {
      case "text":
        return finishText(node.value, pieces, place);
      case "comment":
        return { ...node, value: restore(node.value, pieces) };
      case "raw":
        return node;
      case "element": {
        const inside = place === "literal" ? place : (PLACE_INSIDE.get(node.tagName) ?? place);
        const properties = Object.entries(node.properties).map(([name, value]): [string, Property] => [
          name,
          restoreProperty(value, pieces),
        ]);
        return { ...node, properties: Object.fromEntries(properties), children: finish(node.children, pieces, inside) };
      }
    }
  });
}

// Parsing the HTML again makes it well-formed, as on the markdown path: an
// unclosed tag in one text file can't swallow the rest of the page.
const textileHtmlProcessor = unified().use(rehypeRaw).use(rehypeStringify);

/**
 * Textile, with bare URLs and `->` set aside before it runs and put back after.
 *
 * Upstream ran `text::auto_link_urls()` on the raw source BEFORE Textile
 * (`MY_format.php:52`). That kept URLs away from Textile's typography, but it
 * also rewrote the URL half of `"text":http://…` links and `!http://…!` images
 * into `<a>` tags, so Textile no longer saw them as links or images. Setting
 * aside only the URLs Textile doesn't own keeps both: `800x600` or `--` inside a
 * URL stays as typed, and Textile links and images still work.
 */
function renderTextile(raw: string): string {
  // textile-js reads a byte-order mark before `h1.` as text, and trailing blank lines as an empty <p>.
  const source = raw.replace(/^\uFEFF/, "").trimEnd();
  const pieces: string[] = [];
  const setAside = (piece: string): string => token(pieces.push(piece) - 1);
  let html: string;
  try {
    html = textileToHtml(source.replace(PROTECTED_URL, setAside).replace(ARROW, setAside));
  } catch (err) {
    // Lenient like the loader: one bad file must not fail the build, but say which text fell back.
    console.warn(`[renderText] Textile failed (${String(err)}); rendering this text as plain text: ${JSON.stringify(source.slice(0, 60))}`);
    return renderPlain(raw);
  }
  const tree: Root = textileHtmlProcessor.runSync({ type: "root", children: [{ type: "raw", value: html }] });
  // A fragment never holds a doctype; the filter is for the types.
  tree.children = finish(tree.children.filter((node) => node.type !== "doctype"), pieces, "prose");
  return textileHtmlProcessor.stringify(tree);
}

const RENDER: Record<Renderer, (raw: string) => string> = {
  none: renderPlain,
  textile: renderTextile,
  markdown: (raw) => String(markdownProcessor.processSync(raw)),
};

/** Render a raw text body to HTML. An empty one renders nothing. */
export function renderText(raw: string, renderer: Renderer): string {
  if (!Object.hasOwn(RENDER, renderer)) throw new Error(`renderText: unknown renderer ${JSON.stringify(renderer)}`);
  return raw.trim() ? RENDER[renderer](raw) : "";
}
