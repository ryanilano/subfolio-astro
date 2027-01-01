// Read by ESLint only (tsconfig.eslint.json). Plain TypeScript can't read .astro files, so every
// import of one would count as untyped. `astro check` reads the real types, and tsconfig.json
// leaves this file out so a wrong .astro import still fails there.
declare module "*.astro" {
  const component: import("astro/runtime/server/index.js").AstroComponentFactory;
  export default component;
}
