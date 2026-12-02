export function middleTruncate(value: string, head = 8, tail = 6): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}

export function incidentDisplayTitle(title: string): string {
  const stripped = title.replace(/^\s*(?:\[(?:critical|high|medium|low)\]\s*[:\-–—]?\s*|(?:critical|high|medium|low)(?:\s*[:\-–—]\s*|\s+))/iu, "");
  return stripped.trim() || title;
}

export function fullTimestamp(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Timestamp unavailable";
  return `Local: ${date.toLocaleString(undefined, { dateStyle: "full", timeStyle: "long" })}\nUTC: ${date.toISOString()}`;
}

export function pathSummary(path: string) {
  const parts = path.split(/[\\/]+/u).filter(Boolean);
  const filename = parts.at(-1) ?? path;
  const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/iu.exec(filename)?.[0];
  return { identifier: uuid ?? filename, destination: parts.slice(0, -1).join(" / ") || "Destination not reported" };
}

export function allowsQueueShortcut(event: Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">, editing: boolean): boolean {
  return !editing && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && ["/", "r", "Escape"].includes(event.key);
}
