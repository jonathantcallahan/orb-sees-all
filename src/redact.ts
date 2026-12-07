/** Things that look like credentials: API tokens, keys, JWTs and bearer headers. */
const SECRETS: RegExp[] = [
  /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g,
  /\bATATT[A-Za-z0-9_=-]{20,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bsk-ant-[A-Za-z0-9_-]{20,}/g,
  /\bsk-[A-Za-z0-9]{32,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /([?&](?:token|access_token|key|api_key|apikey|sig|signature|code|password)=)[^&\s"']+/gi,
];

/** The most of an error that's kept. */
const MOST = 2000;

/**
 * An error as it's saved: credentials replaced, the home folder shortened to ~ (it names the user),
 * and cut to a length worth keeping.
 */
export function redact(text: string, home?: string | null): string {
  let out = SECRETS.reduce((t, re) => t.replace(re, (m, keep?: string) => (typeof keep === "string" && m.startsWith(keep) ? `${keep}[redacted]` : "[redacted]")), text);
  if (home && home.length > 1) out = out.split(home.replace(/\/$/, "")).join("~");
  out = out.replace(/\/Users\/[^/\s"']+/g, "~").replace(/C:\\Users\\[^\\\s"']+/gi, "~");
  return out.length > MOST ? `${out.slice(0, MOST - 1)}…` : out;
}
