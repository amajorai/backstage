// Images as the Gemini APIs take them inline: base64 data and its type.

const DATA_URL_TYPE = /^data:([^;,]+)/;

/**
 * An input image as Gemini takes it: the base64 data and its type. A data URL
 * says its own type (a WebP or JPEG thumbnail must not be sent as PNG); bare
 * base64 uses `fallbackType`.
 */
export function inlineImage(
  image: string,
  fallbackType: string
): { mimeType: string; data: string } {
  const comma = image.indexOf(",");
  if (comma === -1) {
    return { mimeType: fallbackType, data: image };
  }
  return {
    mimeType: DATA_URL_TYPE.exec(image)?.[1] ?? fallbackType,
    data: image.slice(comma + 1),
  };
}
