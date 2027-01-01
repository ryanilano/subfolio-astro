# Subfolio-Astro Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- Google Analytics works again: `google_analytics_code` in `config/settings.yml` now takes a Google Analytics 4 ID (`G-...`) and loads Google's current tag instead of the retired `ga.js`. An old `UA-` code adds no script and prints a build warning.
- An unknown `listing_mode` (a typo) now gives the plain list. Before, it gave a list with a CSS class no theme styles.
- An image the thumbnail step can't read is now named in the build log, with the reason. Before, it was only counted.

### Removed

- The cost report command, `npm run ledger`, and its JSON file, `docs/ledger-perf.json`. It was a tool for this repo only; no site used it.
- The page-transition flag, which no config key could switch on. It left an unused style block on every page and a script no page linked.
- The Flash view. No browser plays Flash any more, so a `.swf` page now shows the plain download box, like any file type without a view of its own. The file, its icon and its listing row stay as they were.
- The unused search box code in `public/js/main.js`, with the two libraries only it used (SerializeJSON and fecha). No page of this port has a search box, so nothing on screen changes. Author HTML that relied on `data-search`, `data-behavior="search_field"`, `$.serializeJSON` or `window.fecha` no longer finds them.
- The top banner linking to the Subfolio-Astro docs ("Docs & source · live Subfolio-Astro demo") is gone from every page, along with its `SUBFOLIO_DEMO_BANNER` switch. The README still links to the docs, and the default footer credit (`site_footer_credit` in `config/settings.yml`) still links to the source.

### Fixed

- Dot-prefixed and `-access` files and folders under `public/` (a `.gitignore` in a mirrored folder, a `.DS_Store`, a `-access` file) no longer ship: Astro copies `public/` untouched, so the build now removes every such path from `dist/` after it finishes, keeping the root `/.well-known/` and `/.nojekyll`.
- The ryanilano theme's favicon pointed at `/config/themes/default/images/favicon.ico`, a PHP-engine path the port never serves, so every page asked for a missing file. It now uses `/images/favicon.ico` from `public/`, like the default theme.
- A damaged HEIC or AVIF whose EXIF block gives a wrong position for its data no longer publishes with its GPS location still inside: the whole EXIF block is now blanked.
- Replacing an image no longer leaves the old picture's larger thumbnail sizes in the cache, where the page could still offer them.
- The left and right arrow keys open the previous and next item again. The script looked for `#previous` and `#next`, ids the PHP pages had and this port had left out; the header's arrows carry them now. Keys pressed in a text field, in an audio or video player, or together with Cmd, Ctrl, Alt or Shift keep their own meaning, and that also holds for the up, down and Escape shortcuts. On a full-size picture that is wider than the window, left and right scroll the picture.
- "Collapse Header" works again: it hides the logo row, opens it again, and the choice lasts from page to page. The link asked the script for a behaviour that does not exist, and it lacked the class the theme styles. It now has the PHP page's id, class and behaviour name, so the small grey handle under the header shows; before, the link was there but invisible. Screen readers hear whether the header is open, and the hidden logo no longer takes the keyboard focus. The handle is a darker grey than in the PHP version, whose grey was too faint to see well: it is now 3:1 on the background, the WCAG AA minimum for a control.
- A file deleted from an `.oplx` folder no longer stays in the published zip when the build reuses its cache. The zip is now rebuilt when a file in the folder is added or deleted, or when its name, size or date changes, also to an older date.
- A `.slide` folder whose first item is a `.link` or `.pop` no longer sends visitors to a missing page. Its listing row, redirect and breadcrumb now all open the first file that has a page; with none, the folder shows its normal listing and its row links there.
- A feature card's `image:` that leads out of the content folder, with `../` or through a link, is no longer opened for its size. The card uses the size in the `.ftr`, and the build goes on.
- A theme's `site_logo_url` or `site_favicon_url` can be a full web address (`https://`, `http://` or `//`). It now goes out as written; before, a "/" was put in front of it and the picture was missing. Paths to files in `public/` work as before.

## [1.0.0] - 2026-11-28

First tagged release of the Astro port of Subfolio. It covers everything from the first commit through [#44](https://github.com/ryanilano/subfolio-astro/pull/44).

### Added

- Astro content loader that walks a content folder at build time and applies Subfolio's file-naming conventions (`-t-`/`-m-`/`-b-` embeds, `.link`/`.cut`/`.pop`/`.ftr`/`.slide`/`.site`/`.oplx`/`.rss` enhancers, `-hidden`, `-access`), with `config/settings.yml` and per-theme `options.yml` loading ([#7](https://github.com/ryanilano/subfolio-astro/pull/7)).
- Per-theme CSS override layer and the ryanilano theme, matched to the 2015 site ([#9](https://github.com/ryanilano/subfolio-astro/pull/9), [#13](https://github.com/ryanilano/subfolio-astro/pull/13), [#29](https://github.com/ryanilano/subfolio-astro/pull/29)).
- Textile rendering for text embeds, chosen with `SUBFOLIO_TEXT_RENDERING` ([#30](https://github.com/ryanilano/subfolio-astro/pull/30)).
- SVG and WebP files shown as images ([#31](https://github.com/ryanilano/subfolio-astro/pull/31)); audio and video played with native media elements ([6c76a7b](https://github.com/ryanilano/subfolio-astro/commit/6c76a7b527e1d4d6682e1966e86f3ed7fa3a5dd6)).
- Location data stripped from published images by default, with `strip_location` and `strip_all_metadata` settings ([#33](https://github.com/ryanilano/subfolio-astro/pull/33)).
- Optional `.info` alt text for images and folder page meta ([#34](https://github.com/ryanilano/subfolio-astro/pull/34)).
- Open Graph, Twitter Card and canonical tags ([#4](https://github.com/ryanilano/subfolio-astro/pull/4)); env-overridable site URL and noindex flag ([#6](https://github.com/ryanilano/subfolio-astro/pull/6)).
- Opt-in Plausible analytics per deploy ([#26](https://github.com/ryanilano/subfolio-astro/pull/26)); opt-in switches to hide the demo banner and add a footer credit line ([#28](https://github.com/ryanilano/subfolio-astro/pull/28)).
- Live demo of `content/examples/` on GitHub Pages ([#17](https://github.com/ryanilano/subfolio-astro/pull/17), [#19](https://github.com/ryanilano/subfolio-astro/pull/19)), next to the Cloudflare Pages deploy, which runs only after the smoke and SEO suites pass ([#14](https://github.com/ryanilano/subfolio-astro/pull/14)).
- Test suites: smoke, unit, SEO, accessibility (contrast and axe) and performance budget, gated in CI ([#14](https://github.com/ryanilano/subfolio-astro/pull/14), [#15](https://github.com/ryanilano/subfolio-astro/pull/15)); Claude PR review workflows ([#32](https://github.com/ryanilano/subfolio-astro/pull/32)).

### Changed

- WCAG 2.1 AA accessibility pass on the default theme ([#1](https://github.com/ryanilano/subfolio-astro/pull/1)).
- Build and performance modernization: SVGO plus lightningcss with a single `browserslist` query, deferred jQuery, high-quality WebP banners, and responsive AVIF/WebP `srcset` images ([#2](https://github.com/ryanilano/subfolio-astro/pull/2), [#3](https://github.com/ryanilano/subfolio-astro/pull/3), [#5](https://github.com/ryanilano/subfolio-astro/pull/5), [#24](https://github.com/ryanilano/subfolio-astro/pull/24)).
- One shared file walker: dot folders are never read, symlinks are followed only inside the content root, and cycles are refused ([#35](https://github.com/ryanilano/subfolio-astro/pull/35)).
- Build caches are keyed by content root and swept of stale files; feed links are limited to http(s); sharp 0.35.5 ([#37](https://github.com/ryanilano/subfolio-astro/pull/37), [#39](https://github.com/ryanilano/subfolio-astro/pull/39), [#40](https://github.com/ryanilano/subfolio-astro/pull/40), [#43](https://github.com/ryanilano/subfolio-astro/pull/43)).
- Licensed AGPL-3.0-or-later with front-door attribution to the original Subfolio by AREA17 ([#21](https://github.com/ryanilano/subfolio-astro/pull/21)); demo footer carries the credit ([#41](https://github.com/ryanilano/subfolio-astro/pull/41), [#42](https://github.com/ryanilano/subfolio-astro/pull/42)).

### Fixed

- Textile keeps top-level HTML5 blocks (`header`, `figure`, `section` and others) instead of escaping them ([#44](https://github.com/ryanilano/subfolio-astro/pull/44)).
- Filenames containing `%`, `#` and `?` publish under their real names; the sitemap follows the listing rules ([#36](https://github.com/ryanilano/subfolio-astro/pull/36), [#39](https://github.com/ryanilano/subfolio-astro/pull/39)).
- Base-path links for the live demo listing, folder, file and slide pages ([#17](https://github.com/ryanilano/subfolio-astro/pull/17), [#18](https://github.com/ryanilano/subfolio-astro/pull/18)).
- Featured files no longer 404 ([#20](https://github.com/ryanilano/subfolio-astro/pull/20)).
- Thumbnail size cap read from `settings.yml`, and featured cards no longer clip their content ([#11](https://github.com/ryanilano/subfolio-astro/pull/11)).
- Malformed RSS feeds fall back to a tolerant re-parse ([3405daf](https://github.com/ryanilano/subfolio-astro/commit/3405daf92ea4446b769d57e32d8f43e67b99bb03)).

## Pre-1.0 notes

Modernized pipeline (was: grunt svgcss + hand-encoded autoprefixer "last 5 versions"):

- SVGs are optimized with SVGO (drops Illustrator cruft, shortens paths) and embedded with mini-svg-data-uri's minimal escaping. This is far smaller than the old `charset=US-ASCII` + full encodeURIComponent() form, pixel-identical rendering.
- Vendor prefixing targets come from a single `browserslist` query (package.json "browserslist": ["defaults"]) via lightningcss's browserslistToTargets()... no more hand-encoded version ints, and IE/dead-browser prefixes are gone.

[1.0.0]: https://github.com/ryanilano/subfolio-astro/releases/tag/v1.0.0
