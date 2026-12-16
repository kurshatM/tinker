// Schema barrel. Drizzle Kit reads from this file (see ../../drizzle.config.ts).
// Per the brief, every table has only `id` + timestamps for now — domain
// columns get added when the corresponding feature ships.

export * from "./users";
export * from "./sessions";
export * from "./mods";
export * from "./mod-versions";
export * from "./inspect-annotations";
export * from "./api-usage";
export * from "./shared-mods";
export * from "./case-evaluations";
export * from "./review";
export * from "./precedents";
