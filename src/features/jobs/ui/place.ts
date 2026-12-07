/** The work-mode label, unless the location already says it ("Remote (Indonesia)" + "Remote"). */
export function modeUnlessInLocation(
  location: string | null,
  workMode: string,
  label: (mode: string) => string,
): string | null {
  if (workMode === "unknown") return null;
  const text = label(workMode);
  return location?.toLowerCase().includes(text.toLowerCase()) ? null : text;
}
