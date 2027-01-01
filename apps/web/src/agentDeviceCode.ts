/** Accept the formatting introduced when users copy a displayed authorization code. */
export function normalizeAgentDeviceCode(value: string) {
  return value.normalize("NFKC").replace(/[\s\u200B-\u200D\uFEFF\u2010-\u2015-]/g, "").toUpperCase();
}

export function validAgentDeviceCode(value: string) {
  return /^[A-F0-9]{12}$/.test(normalizeAgentDeviceCode(value));
}
