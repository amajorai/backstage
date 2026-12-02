/**
 * Items whose name contains the query, ignoring case and surrounding spaces.
 * A blank query returns the list unchanged (same array).
 */
export function filterByName<T extends { name: string }>(
  items: T[],
  query: string
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return items;
  }
  return items.filter((item) => item.name.toLowerCase().includes(needle));
}
