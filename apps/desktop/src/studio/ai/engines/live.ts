// The engines the app uses, and how it reads the speech audio of a project.
// Tests build their own `AiContext` with fake engines instead.

import { type AiContext, loadSpeechAudio } from "@/studio/ai/actions";
import { uhmEngine, vozEngine } from "@/studio/ai/engines/desert-ant-client";
import { sileroEngine } from "@/studio/ai/engines/silero";

export const liveAiContext: AiContext = {
  engines: {
    vad: sileroEngine,
    transcription: vozEngine,
    fillers: uhmEngine,
  },
  loadAudio: loadSpeechAudio,
};
