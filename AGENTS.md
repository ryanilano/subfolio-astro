# AGENTS.md

Astro 6 static port of [Subfolio](https://github.com/ryanilano/subfolio) (PHP) for Cloudflare Pages. A content loader (`src/loaders/`) walks a folder on disk at build time; file-naming conventions encode structure. Site-author docs: [README.md](README.md). Behavior specs: [docs/spec/](docs/spec/). Status: [docs/ROADMAP.md](docs/ROADMAP.md).

## Commands

```sh
npm run build            # gen-* pre-passes + astro check + astro build
npm run lint             # eslint.config.js (build first); no inline disables, an exception is a line there
npm run test             # source lints + smoke tests against dist/ (build first)
npm run test:seo         # head tags against dist/
npm run test:a11y        # axe + contrast (rebuilds)
./dev-content.sh build   # live content from .env.content (README "Content Root")
```

CI deploys only when the build, `lint`, `test`, `test:seo` and `test:a11y:built` pass ([deploy.yml](.github/workflows/deploy.yml)).

## What the tests can't check

- Keep the suite fully green. Never call a red test "known failing": the last two turned out to be a config trap that leaked the content repo's `.git` into `dist/`.
- A green build does not prove a render. Astro ships `{expr}` literally inside `<style>` and raw `<script>` (`is:inline`, `type="text/template"`): build the string in frontmatter and emit it with `set:html`. `tests/unit.agent-rules.test.mjs` flags only a bare `{name}` in `<style>`, `text/template`, `is:inline` and `define:vars` scripts, not `{a + b}`, `{x["y"]}`, `{fn()}`; for a new or changed component, also read its built HTML.
- Escape every value you join into a `set:html` string (`esc()` in `src/layouts/Header.astro`): Astro does not escape it.
- Judge a render in `npm run build && npm run preview`, not dev, and hard-refresh after a rebuild (`/css/main.css` and `/js/main.js` are cached). Popups, masonry, sort links and hover are client-side and untested: check them by eye there.
- Keep markup and CSS classes identical to the PHP output at the pinned upstream commit (README "Upstream reference"). Port logic, not design.
- Read the PHP at the pin, never the fork's HEAD: `git show ec8889e:<path>` (PORT-FACTS.md, "Trap when verifying locally").
- Every walk of the content tree goes through `src/lib/contentWalk.ts`, the one publication policy.
- `-access` files are parsed but not enforced: everything served is public.
- Parse user files leniently: one malformed YAML must not break the build.
- The content dir lives in `.env.content`, never `.env` (README, "Why `.env.content`").
