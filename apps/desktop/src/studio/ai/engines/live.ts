// The engines the app uses, and how it reads the speech audio of a project.
// Tests build their own `AiContext` with fake engines instead.

import { type AiContext, loadSpeechAudio } from "@/studio/ai/actions";
import { uhmEngine } from "@/studio/ai/engines/desert-ant-client";
import { parakeetEngine } from "@/studio/ai/engines/parakeet-client";
import { sileroEngine } from "@/studio/ai/engines/silero";

export const liveAiContext: AiContext = {
  engines: {
    vad: sileroEngine,
    transcription: parakeetEngine,
    fillers: uhmEngine,
  },
  loadAudio: loadSpeechAudio,
};
