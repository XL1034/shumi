export interface BufferedTimeRange {
  start: number;
  end: number;
}

export function readBufferedTimeRanges(
  ranges: TimeRanges,
  duration: number,
  startOffset = 0,
  endOffset = duration,
): BufferedTimeRange[] {
  if (!Number.isFinite(duration) || duration <= 0) {
    return [];
  }

  const rangeStart = Math.max(startOffset, 0);
  const rangeEnd = Math.max(rangeStart, endOffset);
  const relativeDuration = Math.max(rangeEnd - rangeStart, 0);

  if (relativeDuration <= 0) {
    return [];
  }

  const bufferedRanges: BufferedTimeRange[] = [];

  for (let index = 0; index < ranges.length; index += 1) {
    const start = Math.max(ranges.start(index), rangeStart);
    const end = Math.min(ranges.end(index), rangeEnd);

    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      continue;
    }

    bufferedRanges.push({
      start: Math.max(start - rangeStart, 0),
      end: Math.min(end - rangeStart, relativeDuration),
    });
  }

  return bufferedRanges;
}
