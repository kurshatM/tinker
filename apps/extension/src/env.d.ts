// Build-time constants added in wxt.config.ts (vite `define`).
interface ImportMetaEnv {
  /** true in store builds (`wxt zip`, or TINKER_STORE_BUILD=1): mod JS never runs. */
  readonly TINKER_STORE_BUILD?: boolean;
}

declare module "*?raw" {
  const source: string;
  export default source;
}
