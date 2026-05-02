export function extractTag(text, tagName) {
  const re = new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`);
  const m = text.match(re);
  return m ? m[1] : "";
}

export function extractGeneration(text) {
  return {
    css: extractTag(text, "CSS"),
    js: extractTag(text, "JS"),
  };
}

export function extractVerification(text) {
  const status = extractTag(text, "STATUS").trim().toLowerCase();
  if (status === "fix") {
    return {
      status: "fix",
      css: extractTag(text, "CSS"),
      js: extractTag(text, "JS"),
      reasoning: extractTag(text, "REASONING"),
    };
  }
  return {
    status: "success",
    notes: extractTag(text, "NOTES"),
  };
}
