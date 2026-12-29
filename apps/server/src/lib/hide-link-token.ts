const RESET_LINK = /(\/reset-password\/)[^/?#\s]+/g;
const TOKEN_VALUE = /([?&]token=)[^&#\s]+/g;
const SOCIAL_CALLBACK = /(\/api\/social\/callback\/[^?#\s]*)\?\S*/g;

/**
 * An address without the secret of a link from one of our mails, or the code a
 * social network sends back. Whoever reads a log must not be able to open a
 * password reset link or link an account with a code that is still good.
 */
export function hideLinkToken(address: string): string {
  return address
    .replace(RESET_LINK, "$1[redacted]")
    .replace(TOKEN_VALUE, "$1[redacted]")
    .replace(SOCIAL_CALLBACK, "$1?[redacted]");
}
