export function timeAgo(dateStr: string): string {
  if (!dateStr) return "—";
  const ts = new Date(dateStr).getTime();
  if (Number.isNaN(ts)) return "—";
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatUtc(dateStr: string): string {
  if (!dateStr) return "—";
  const value = new Date(dateStr);
  if (Number.isNaN(value.getTime())) return "—";
  return value.toISOString().replace("T", " ").replace(".000Z", "Z");
}

export function ageHours(dateStr: string): number | null {
  if (!dateStr) return null;
  const ts = new Date(dateStr).getTime();
  if (Number.isNaN(ts)) return null;
  return (Date.now() - ts) / 3_600_000;
}

export function ageDays(dateStr: string): number | null {
  const hours = ageHours(dateStr);
  if (hours === null) return null;
  return hours / 24;
}
