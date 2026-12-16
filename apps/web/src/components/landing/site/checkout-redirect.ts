/**
 * Where a buyer goes after paying: always this site's own success page.
 * Polar's "success" message names a full address; only the checkout number
 * is taken from it, so no message can send a buyer to another page.
 */
export function successPath(successUrl: unknown): string {
  let checkoutId: string | null = null;
  try {
    checkoutId = new URL(String(successUrl)).searchParams.get("checkout_id");
  } catch {
    // Not an address: the page works without the number.
  }
  return checkoutId
    ? `/success?checkout_id=${encodeURIComponent(checkoutId)}`
    : "/success";
}
