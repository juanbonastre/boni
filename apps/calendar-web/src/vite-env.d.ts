/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Whether this build has the invented calendar in it (`vite.config.ts`, A-64): never a published one. */
  readonly BONI_SAMPLE: boolean;
}
