export function art(slot: string) {
  const compact =
    typeof window !== "undefined" && matchMedia("(max-width:700px)").matches;
  return "/archive/" + slot + (compact ? "-sm" : "") + ".webp";
}
