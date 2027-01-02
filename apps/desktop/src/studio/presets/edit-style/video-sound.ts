// What a style has to hear of a video: its pauses in speech and how loud the
// voice is. Both are kept as long as the decoded sound they are from, so
// comparing and applying listen once.

import { type AiContext, NoSpeechTrackError } from "@/studio/ai/actions";
import {
  type PcmAudio,
  pcmDurationMs,
  speechTrackOf,
} from "@/studio/ai/audio-source";
import {
  MIN_SILENCE_LENGTH_MS,
  silencesBetween,
  speechSegments,
  speechThreshold,
} from "@/studio/ai/vad-segments";
import type { TimeRange } from "@/studio/lib/timeline";
import {
  createLoudnessMeter,
  type Loudness,
} from "@/studio/presets/edit-style/loudness";
import type { VoiceLoudness } from "@/studio/presets/edit-style/sound-rule";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";

const SENSITIVITY = 0.5;
/** The voice plays on both speakers: twice the power of one. */
const TWO_SPEAKERS_LU = 3.01;
/** Seconds of sound measured before the window gets its turn. */
const SECONDS_AT_ONCE = 60;

const pauses = new WeakMap<PcmAudio, TimeRange[]>();
const loudness = new WeakMap<PcmAudio, Loudness | null>();

/** Null when the recording has no sound. */
const loadSpeech = async (
  editor: VideoEditorStore,
  ai: AiContext
): Promise<PcmAudio | null> => {
  try {
    return await ai.loadAudio(editor);
  } catch (error) {
    if (error instanceof NoSpeechTrackError) {
      return null;
    }
    throw error;
  }
};

/** Every pause of the recording, source time; none when it has no sound. */
export const readPauses = async (
  editor: VideoEditorStore,
  ai: AiContext
): Promise<TimeRange[]> => {
  const audio = await loadSpeech(editor, ai);
  if (!audio) {
    return [];
  }
  const known = pauses.get(audio);
  if (known) {
    return known;
  }
  const { frameMs, probabilities } = await ai.engines.vad.analyse(audio, {});
  const speech = speechSegments(probabilities, frameMs, {
    onThreshold: speechThreshold(SENSITIVITY),
  });
  // A recording without one word is not one long pause to cut away.
  const found =
    speech.length === 0
      ? []
      : silencesBetween(speech, pcmDurationMs(audio), {
          minSilenceMs: MIN_SILENCE_LENGTH_MS,
          paddingMs: 0,
        }).map(({ start, end }) => ({
          start: start + audio.offsetMs,
          end: end + audio.offsetMs,
        }));
  pauses.set(audio, found);
  return found;
};

const nextTurn = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const measureLoudness = async ({
  samples,
  sampleRate,
}: PcmAudio): Promise<Loudness | null> => {
  const meter = createLoudnessMeter(sampleRate);
  const length = sampleRate * SECONDS_AT_ONCE;
  for (let from = 0; from < samples.length; from += length) {
    meter.add(samples.subarray(from, from + length));
    await nextTurn();
  }
  return meter.read();
};

/** How loud the speech is; null without sound, or when all of it is silent. */
export const readVoice = async (
  editor: VideoEditorStore,
  ai: AiContext
): Promise<VoiceLoudness | null> => {
  const track = speechTrackOf(editor.getState().project.sources);
  const audio = track ? await loadSpeech(editor, ai) : null;
  if (!(track && audio)) {
    return null;
  }
  const known = loudness.get(audio);
  const measured = known === undefined ? await measureLoudness(audio) : known;
  loudness.set(audio, measured);
  return (
    measured && {
      peak: measured.peak,
      lufs: measured.lufs + TWO_SPEAKERS_LU,
      volume: track.kind === "microphone" ? "microphoneGain" : "systemGain",
    }
  );
};
