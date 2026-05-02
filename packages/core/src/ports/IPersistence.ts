// IPersistence — re-injects enabled mods on page load.
// One implementation today (`ReinjectOnLoad`); kept behind an interface so the
// content script's bootstrap is testable and so a "no-persist" mode can be
// dropped in later (e.g. for SmartInspect-only sessions).

export interface IPersistence {
  loadAndInject(): Promise<void>;
}
