// Reactive store for popup-persisted preferences:
//   - apiKey
//   - modelPreference   ("auto" | "opus" | "sonnet" | "haiku")
//   - modePreference    ("quick" | "verified" | "perfected")
//   - scopePreference   ("page" | "domain")

import type { InspectorMode, ModelOverride } from "@tinker/core";

export interface SettingsState {
  apiKey: string | null;
  modelPreference: ModelOverride;
  modePreference: InspectorMode;
  scopePreference: "page" | "domain";
}

export interface SettingsStore {
  readonly value: SettingsState;
  load(): Promise<void>;
  set<K extends keyof SettingsState>(key: K, value: SettingsState[K]): Promise<void>;
}

export function createSettingsStore(): SettingsStore {
  // TODO.
  throw new Error("createSettingsStore stub");
}
