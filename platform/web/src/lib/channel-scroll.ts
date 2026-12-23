/** Stop at the first column from which all remaining metrics fit. A hidden
 * column has zero width. An oversized last metric still needs its far edge. */
export function channelScrollStops(widths: number[], available: number): number[] {
  const overflow = widths.reduce((sum, width) => sum + width, 0) - available;
  const stops = [0];
  if (available <= 0) return stops;
  let left = 0;
  for (const width of widths) {
    if (left >= overflow - 0.5) break;
    if (!width) continue;
    left += width;
    if (width > available) {
      stops.push(left - available);
      if (left - available >= overflow - 0.5) break;
    }
    stops.push(left);
  }
  return stops;
}

/** Advance a page without skipping a partially visible metric. */
export function channelScrollTarget(stops: number[], current: number, available: number, direction: number) {
  const ahead = stops.filter(stop => (stop - current) * direction > 1);
  if (direction < 0) ahead.reverse();
  return ahead.findLast(stop => Math.abs(stop - current) <= available + 1) ?? ahead[0] ?? current;
}
