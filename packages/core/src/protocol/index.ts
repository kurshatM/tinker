// Public surface of the XML-tagged Claude protocol module.
// This protocol is the wire format used between the extension and the Claude
// API. JSON was tried in v1 and broke when JS code contained quotes — XML tags
// are the load-bearing reason this module exists.

export * from "./tags.js";
export * from "./types.js";
export * from "./parser.js";
export * from "./generation.parser.js";
export * from "./verification.parser.js";
export * from "./sharpening.parser.js";
export * from "./prompts/index.js";
