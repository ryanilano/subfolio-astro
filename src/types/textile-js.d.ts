/** `textile-js` (MIT, https://github.com/borgar/textile-js) ships no types. This is the one call renderText.ts makes. */
declare module "textile-js" {
  export default function textile(source: string): string;
}
