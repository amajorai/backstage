const RESET_LINK = /(\/reset-password\/)[^/?#\s]+/g;
const TOKEN_VALUE = /([?&]token=)[^&#\s]+/g;

/**
 * An address without the secret of a link from one of our mails. Whoever reads
 * a log must not be able to open a password reset link that is still good.
 */
export function hideLinkToken(address: string): string {
  return address
    .replace(RESET_LINK, "$1[redacted]")
    .replace(TOKEN_VALUE, "$1[redacted]");
}
