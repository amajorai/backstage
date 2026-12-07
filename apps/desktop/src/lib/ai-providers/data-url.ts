const DATA_URL_MEDIA_TYPE = /^data:([^;,]+)[;,]/;

export interface InlineImage {
  /** Base64 without the `data:` prefix. */
  base64: string;
  mediaType: string;
}

/** Splits a data URL (or bare base64) into its media type and base64 payload. */
export const parseDataUrl = (
  value: string,
  fallbackMediaType = "image/png"
): InlineImage => {
  if (!value.startsWith("data:")) {
    return { base64: value, mediaType: fallbackMediaType };
  }
  const comma = value.indexOf(",");
  const mediaType = value.match(DATA_URL_MEDIA_TYPE)?.[1] ?? fallbackMediaType;
  return { base64: comma >= 0 ? value.slice(comma + 1) : "", mediaType };
};

export const toDataUrl = (image: InlineImage): string =>
  `data:${image.mediaType};base64,${image.base64}`;
