// Reads the `source` argument of backstage_add_image_layer: one of a file
// path, an http(s) URL or base64 data with its MIME type.

import type { ImageSource } from "./image-host";
import { obj, str, type ToolArgs } from "./types";

const HTTP_URL = /^https?:\/\//i;

/** The image source in `args.source`, or the reason it cannot be used. */
export const readImageSource = (args: ToolArgs): ImageSource | string => {
  const source = obj(args, "source") ?? {};
  const path = str(source, "path");
  const url = str(source, "url");
  const base64 = str(source, "base64");
  const given = [path, url, base64].filter(
    (value) => value !== undefined
  ).length;
  if (given !== 1) {
    return "source needs exactly one of path, url or base64";
  }
  if (path !== undefined) {
    return { kind: "path", path };
  }
  if (url !== undefined) {
    if (!HTTP_URL.test(url)) {
      return "source.url must start with http:// or https://";
    }
    return { kind: "url", url };
  }
  const mimeType = str(source, "mimeType");
  if (!mimeType) {
    return "source.mimeType is required with source.base64";
  }
  return { kind: "base64", base64: base64 ?? "", mimeType };
};
