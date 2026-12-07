/**
 * What a draft still needs before it can be published, as prose, or null when
 * nothing. Mirrors requirePublishable in backend/src/lib/reviewDrafts.ts, which
 * is authoritative.
 */
export function missingToPublish(review: {
  rating: number | null;
  yearPlayed?: number | null;
  hoursPlayed?: number | null;
}): string | null {
  const missing = [
    review.rating === null && "a score",
    review.yearPlayed == null && "the year played",
    review.hoursPlayed == null && "hours played",
  ].filter((field): field is string => field !== false);
  const last = missing.pop();
  if (last === undefined) return null;
  return missing.length ? `${missing.join(", ")} and ${last}` : last;
}
