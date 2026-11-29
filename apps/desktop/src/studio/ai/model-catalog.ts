// The local models Backstage uses, with what Settings > Local AI shows about
// them. Sizes are the download a user sees on first use.

import desktopPackage from "../../../package.json";

export type LocalModelId = "silero-vad" | "voz" | "uhm";

export interface LocalModelInfo {
  id: LocalModelId;
  name: string;
  /** Who made it, as the credit reads. */
  by: string;
  purpose: string;
  /** Download size, for the settings list. */
  sizeLabel: string;
  license: string;
  licenseUrl: string;
  /** True when the model ships inside the app (nothing to download or delete). */
  bundled: boolean;
  /** Engine id stored with what the model produced (`Transcript.model.engine`). */
  engine: string;
  /** SDK or model version, stored with a transcript. */
  version: string;
}

const dependencyVersion = (name: string): string =>
  (desktopPackage.dependencies as Record<string, string | undefined>)[name] ??
  "unknown";

export const LOCAL_MODELS: Record<LocalModelId, LocalModelInfo> = {
  "silero-vad": {
    id: "silero-vad",
    name: "Silero VAD",
    by: "Silero Team",
    purpose: "Finds silences to cut. Works in any language.",
    sizeLabel: "2 MB, built in",
    license: "MIT",
    licenseUrl: "https://github.com/snakers4/silero-vad",
    bundled: true,
    engine: "silero-vad",
    version: "5",
  },
  voz: {
    id: "voz",
    name: "Voz",
    by: "Desert Ant Labs",
    purpose: "Transcribes speech with a time on every word, in 25 languages.",
    sizeLabel: "409 MB",
    license: "Desert Ant Labs Source-Available License",
    licenseUrl: "https://license.desertant.com",
    bundled: false,
    engine: "desert-ant-voz",
    version: dependencyVersion("@desert-ant-labs/voz"),
  },
  uhm: {
    id: "uhm",
    name: "Uhm",
    by: "Desert Ant Labs",
    purpose: "Finds filler words such as um, uh and hmm.",
    sizeLabel: "51 MB",
    license: "Desert Ant Labs Source-Available License",
    licenseUrl: "https://license.desertant.com",
    bundled: false,
    engine: "desert-ant-uhm",
    version: dependencyVersion("@desert-ant-labs/uhm"),
  },
};

export const LOCAL_MODEL_ORDER: readonly LocalModelId[] = [
  "silero-vad",
  "voz",
  "uhm",
];
