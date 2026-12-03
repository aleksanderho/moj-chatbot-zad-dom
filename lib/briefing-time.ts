export const BRIEFING_TIMEZONE = "Europe/Warsaw";

const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: BRIEFING_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function localParts(value: Date) {
  const parts = calendar.formatToParts(value);
  const read = (type: string) => Number(parts.find(part => part.type === type)!.value);
  return { year: read("year"), month: read("month"), day: read("day"), hour: read("hour"), minute: read("minute"), second: read("second") };
}

/** Północ lokalna przeliczona na UTC; offset pobieramy z Intl, nie zakładamy doby 24 h. */
function midnightUtc(year: number, month: number, day: number) {
  const wallTime = Date.UTC(year, month - 1, day);
  let instant = wallTime;
  for (let attempt = 0; attempt < 2; attempt++) {
    const local = localParts(new Date(instant));
    const seenWallTime = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
    instant += wallTime - seenWallTime;
  }
  return new Date(instant).toISOString();
}

export function briefingDay(now = new Date()) {
  const { year, month, day } = localParts(now);
  return {
    day: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    startUtc: midnightUtc(year, month, day),
    endUtc: midnightUtc(year, month, day + 1),
  };
}

export function formatBriefingTime(value: string | Date) {
  const text = new Intl.DateTimeFormat("pl-PL", {
    timeZone: BRIEFING_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "longOffset",
  }).format(new Date(value));
  return `${text.replace("GMT", "UTC")} (${BRIEFING_TIMEZONE})`;
}
