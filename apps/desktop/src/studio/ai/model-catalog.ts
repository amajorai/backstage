// The local models Backstage uses, with what Settings > Local AI shows about
// them. Sizes are the download a user sees on first use.

import {
  PARAKEET_ENGINE_ID,
  PARAKEET_MODEL_NAME,
  PARAKEET_REVISION,
} from "@/studio/ai/engines/parakeet";
import desktopPackage from "../../../package.json";

export type LocalModelId = "silero-vad" | "parakeet" | "uhm";
/** The models that are downloaded (and can be deleted). */
export type DownloadableModelId = "parakeet" | "uhm";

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
  /** SDK, model or weights version. */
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
  parakeet: {
    id: "parakeet",
    name: PARAKEET_MODEL_NAME,
    by: "NVIDIA",
    purpose: "Transcribes speech with a time on every word, in 25 languages.",
    sizeLabel: "1.2 GB with a graphics card, 640 MB without",
    license: "CC BY 4.0",
    licenseUrl: "https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3",
    bundled: false,
    engine: PARAKEET_ENGINE_ID,
    version: PARAKEET_REVISION,
  },
  uhm: {
    id: "uhm",
    name: "Uhm",
    by: "Desert Ant Labs",
    purpose: "Finds filler words such as um, uh and hmm.",
    sizeLabel: "24 MB, downloaded again after each app start",
    license: "Desert Ant Labs Source-Available License",
    licenseUrl: "https://license.desertant.com",
    bundled: false,
    engine: "desert-ant-uhm",
    version: dependencyVersion("@desert-ant-labs/uhm"),
  },
};

export const LOCAL_MODEL_ORDER: readonly LocalModelId[] = [
  "silero-vad",
  "parakeet",
  "uhm",
];

export const isDownloadable = (id: LocalModelId): id is DownloadableModelId =>
  id === "parakeet" || id === "uhm";
