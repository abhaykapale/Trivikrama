/** Fail closed before creating a client or writing any fixtures. Never log URIs. */
export function requireAiInsightTestUri(environment: NodeJS.ProcessEnv): string {
  if (environment.NODE_ENV === "production") throw new Error("Integration tests refuse production mode.");
  const value = environment.TEST_MONGODB_URI;
  if (!value) throw new Error("An explicit isolated TEST_MONGODB_URI is required.");
  let testUrl: URL;
  try { testUrl = new URL(value); } catch { throw new Error("TEST_MONGODB_URI must be a valid MongoDB URI."); }
  if (!["mongodb:", "mongodb+srv:"].includes(testUrl.protocol) || !/(?:^|[_-])test(?:$|[_-])/iu.test(testUrl.pathname.slice(1))) throw new Error("TEST_MONGODB_URI must name an explicitly marked test database.");
  if (environment.MONGODB_URI) {
    let workingUrl: URL;
    try { workingUrl = new URL(environment.MONGODB_URI); } catch { throw new Error("Cannot establish database isolation from the working configuration."); }
    if (decodeURIComponent(testUrl.pathname) === decodeURIComponent(workingUrl.pathname)) throw new Error("Test and working databases must have different names.");
  }
  return value;
}
