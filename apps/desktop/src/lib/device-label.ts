// The name of this computer in the list of a license's devices. It says the
// kind of system and a random code that tells two of the same kind apart,
// never the computer's own name or the name of a person.

/** No vowels and nothing that looks like something else: 0 O, 1 I L. */
const CODE_LETTERS = "23456789BCDFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 4;

const SYSTEMS: [RegExp, string][] = [
  [/Windows/, "Windows PC"],
  [/Mac/, "Mac"],
  [/Linux/, "Linux PC"],
];

/** Such as "Windows PC 7KQF", with a new code every time. */
export const createDeviceLabel = (userAgent = navigator.userAgent): string => {
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent));
  const code = Array.from(
    crypto.getRandomValues(new Uint8Array(CODE_LENGTH)),
    (byte) => CODE_LETTERS[byte % CODE_LETTERS.length]
  );
  return `${system?.[1] ?? "Computer"} ${code.join("")}`;
};
