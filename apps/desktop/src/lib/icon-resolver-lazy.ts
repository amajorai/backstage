// The icon resolver pulls in every Lucide and HugeIcons component (several MB
// of JS). Only AI carousel generation needs it, so it is loaded on demand and
// cached here instead of being part of the startup bundle.

type IconResolverModule = typeof import("./icon-resolver");

let loaded: IconResolverModule | null = null;
let pending: Promise<IconResolverModule> | null = null;

export function loadIconResolver(): Promise<IconResolverModule> {
  if (loaded) {
    return Promise.resolve(loaded);
  }
  pending ??= import("./icon-resolver").then((mod) => {
    loaded = mod;
    return mod;
  });
  return pending;
}

/** The resolver if it has already been loaded, otherwise null. */
export function getLoadedIconResolver(): IconResolverModule | null {
  return loaded;
}
