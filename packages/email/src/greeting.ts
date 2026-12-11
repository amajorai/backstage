const PLAIN_NAME = /^[\p{L}\p{M}][\p{L}\p{M}' -]{0,39}$/u;
const SPACES = /\s+/g;

/**
 * "Hey Sam," or "Hey there,". The name comes from a public form, and anyone
 * can type any address into it, so only a short, plain name is ever echoed
 * back: no links, digits, dots or @, nothing that turns the greeting into an
 * advert sent in our name.
 */
export function greeting(name?: string | null): string {
  const clean = (name ?? "").replace(SPACES, " ").trim();
  return PLAIN_NAME.test(clean) ? `Hey ${clean},` : "Hey there,";
}
