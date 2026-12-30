/** A copy of the set with an item in it or not. */
export function withItem<T>(
  items: ReadonlySet<T>,
  item: T,
  isIncluded: boolean
): Set<T> {
  const next = new Set(items);
  if (isIncluded) {
    next.add(item);
  } else {
    next.delete(item);
  }
  return next;
}
