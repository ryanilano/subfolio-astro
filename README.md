# Subfolio-Astro

AstroJS port of [Subfolio](https://github.com/ryanilano/subfolio) — a no-database file browser that turns a folder on disk into a themeable web gallery. The project has been reimagined from its original Kohana 2.x / PHP 5.6 stack to an **Astro static site** (Cloudflare Pages target, hybrid-ready). See it Live https://ryanilano.github.io/subfolio-astro/

![Headline: This folder is this website. Five files on the left become a page with a heading and four posters on the right. Subfolio-Astro, for portfolios and handouts. Free and open source. Serverless. Free hosting on GitHub Pages or Cloudflare Pages.](docs/images/folder-is-website.png)

## Docs

Full conventions reference and getting-started guide: **[Subfolio-Astro docs](https://ryanilano.github.io/subfolio-astro-docs/)**.

## Quickstart

```sh
npm install      # Node 24 (see .nvmrc)
npm run dev      # astro dev → browse the rendered listing/detail pages
npm run build    # astro check (types) + astro build
npm run preview  # serve the static build locally
npm run deploy   # build + publish to Cloudflare Pages (wrangler pages deploy)
```

Content is authored by dropping files into a content directory and naming them by convention (`-t-`/`-m-`/`-b-` embeds, `.link`/`.cut`/`.pop`/`.ftr`/`.slide`/`.site`/`.oplx`/`.rss` enhancers, `-hidden`, `-access`). A custom Astro content **loader** walks that directory at build time and interprets the conventions — this is the port of the old PHP engine (`Filebrowser.php` + `Subfolio.php`).

## Content Root

The loader reads `SUBFOLIO_CONTENT_DIR`, defaulting to the bundled `content/examples/` fixture so the repo runs standalone. Point it at a live Subfolio install's `directory/` to run against real content.

Set it in `.env.content` (gitignored):

```sh
SUBFOLIO_CONTENT_DIR=/path/to/subfolio/directory
```

Then run through `./dev-content.sh` instead of `npm` directly:

```sh
./dev-content.sh          # npm run dev
./dev-content.sh build    # npm run build
./dev-content.sh preview  # npm run preview
```

The wrapper is needed because Astro only loads dotenv values at render time — not at config time when the loader resolves the content dir — and the `gen-*` scripts read no dotfile at all. `dev-content.sh` promotes `SUBFOLIO_CONTENT_DIR` from `.env.content` to a real exported shell var so both build phases see the same value. Plain `npm run dev` still works; it just falls back to `content/examples/`.

> **Why `.env.content` and not `.env`?** Astro auto-loads `.env` at render time only. With the content dir in `.env`, a plain `npm run build` produced a split-brain build: pages came from the fixture while the `/directory/` raw-bytes route walked the live content tree — leaking the content repo's `.git/` into `dist/` and permanently failing two smoke tests. Keeping the value in a file Astro never reads means every build is internally consistent: plain `npm` commands = pure fixture, `./dev-content.sh` = pure live content.

**Build caches.** Thumbnails, embed variants and `.oplx` zips are cached per content root under `.thumb-cache/<key>/`, `.embed-cache/<key>/` and `.oplx-cache/<key>/`, and each `gen-*` run deletes cached files the content no longer produces. Files at the old top level of those folders are never read; delete them once with `rm -rf .thumb-cache .embed-cache .oplx-cache`. An explicit `SUBFOLIO_THUMB_CACHE` (or `_EMBED_`, `_OPLX_`) folder that already holds files is swept only once it carries a `.subfolio-cache-<kind>` marker; the scripts print a warning until then.

**What never publishes.** Dot-prefixed files and folders (`.git`, `.env`, `.DS_Store`) and `-access` files are never read or published, and a symlink is followed only when its target stays inside the content root. This differs from the PHP engine in one way: a dot-prefixed enhancer file such as `.notes.ftr` or `.related.cut` is ignored without a warning. Rename it with a `-` prefix (`-notes.ftr`) to keep it hidden and working.

## Text rendering

Text embeds (`-t-`/`-m-`/`-b-` `.txt` files) and `.txt` detail pages render with the engine named in `SUBFOLIO_TEXT_RENDERING`: `markdown` (default), `textile`, or `none`. Original Subfolio defaulted to Textile, so a folder written for it should be built with:

```sh
SUBFOLIO_TEXT_RENDERING=textile npm run build
```

Textile support uses [`textile-js`](https://github.com/borgar/textile-js) (MIT). Supported syntax, raw-HTML policy and the one deliberate difference from upstream are in [SPEC-config §2a](docs/spec/SPEC-config.md#2a-text_rendering-in-the-astro-port).

## Image location data

Photos often carry the GPS position they were taken at. By default the build removes
location data (EXIF GPS, XMP and IPTC place fields, GeoTIFF tags, a motion photo's
movie position) from every published file whose bytes are a JPEG, PNG, WebP, GIF, TIFF
or HEIF/AVIF image, whatever its extension, including images inside `.oplx` zips. Your
content files are never changed, only the copies in `dist/`, and pixels are not
re-encoded. Some carriers are not removed yet (C2PA
manifests, comments, maker notes, videos); the list is in the spec. Two keys in
`config/settings.yml` (only `true` or `false`; anything else stops the build):

```yaml
strip_location: true        # default; false publishes original bytes
strip_all_metadata: false   # true removes all metadata except colour profile and orientation
```

A recognised image whose metadata can't be parsed safely stops the build with its path
rather than being published. A file with no image signature (an empty file, an SVG or
HTML page named `.png`) is published unchanged with a warning, unless it still holds
EXIF or XMP that tools can read, which also stops the build. A JPEG or PNG cut short in
its image data is scrubbed and published. Details: [SPEC-config §2b](docs/spec/SPEC-config.md#2b-image-metadata-in-the-astro-port-strip_location-strip_all_metadata).

## Layout

- `src/loaders/` — the content loader (one module per concern; see `schema.ts` for the emitted entry shape). - `src/pages/[...path].astro` — catch-all that ports the PHP controller, resolving each entry to a folder/file/single/slide view. - `src/pages/directory/[...path].ts` — raw-bytes endpoint serving file contents under `/directory/<path>`. - `src/components/` — ported `default`-theme listing and per-filekind views. - `config/filekinds.yml` — extension → kind → view mapping (from upstream). - `content/examples/` — bundled fixture exercising every convention. - `docs/` — port plan and reference: [ROADMAP](docs/ROADMAP.md), the [deployment ADR](docs/ADR-deployment.md), and the stack-agnostic [behavior specs](docs/spec/) extracted from the original PHP engine.

## Upstream reference

This port is based on Subfolio as published at `area17/subfolio`, commit [`ec8889e`](https://github.com/ryanilano/subfolio/commit/ec8889e670d5da07159a2e5841e80f964248e610) (16 April 2021), the last commit the upstream project received.

AREA17's repository is no longer on GitHub. [`ryanilano/subfolio`](https://github.com/ryanilano/subfolio) is a public copy that keeps the full upstream history, so the links here point to it. Its `master` has later commits; the pinned commit above is in its history.

Every claim this repository and its [docs](https://ryanilano.github.io/subfolio-astro-docs/) make about the original — file paths, line references, config values, behaviour — refers to that commit. Pinning it means those claims stay checkable even if upstream changes.

## License

Subfolio-Astro is a modified derivative — an Astro port — of [Subfolio](https://github.com/ryanilano/subfolio) by [AREA17](https://area17.com), and is distributed under the **same** license: the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-or-later`).

- Original Subfolio © AREA17.
- Astro port © 2026 Ryan Ilano.

Per the AGPL, the complete corresponding source for the deployed demo is this repository; the live demo footer links back to it.
