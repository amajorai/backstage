// One style from everything measured in a collection. A part says only what
// most of the videos show: a look seen in one of ten is that video's, not
// the style's. Pure.

import { formatPercent } from "@/studio/lib/format";
import {
  type CaptionStyle,
  pickCaptionStyle,
} from "@/studio/presets/caption-style";
import { buildThumbnail } from "@/studio/presets/edit-style/build-thumbnail";
import {
  buildTitles,
  type SeenTitle,
} from "@/studio/presets/edit-style/build-titles";
import {
  DEFAULT_OPENING_TITLE_MS,
  DEFAULT_PUNCH_IN,
  sanitizeEditStyle,
} from "@/studio/presets/edit-style/sanitize";
import {
  middleColor,
  pickField,
  vote,
  type Weighted,
  type WeightedList,
  weightedMedian,
} from "@/studio/presets/edit-style/summary";
import type {
  EditStyle,
  LayoutRule,
  PaceRule,
  SoundRule,
  StyleEvidence,
  StylePart,
  ZoomRule,
} from "@/studio/presets/edit-style/types";
import {
  type CaptionFinding,
  type LayoutFinding,
  type Measured,
  MIN_CONFIDENCE,
  type PaceNumbers,
  type ReferenceMeasurement,
  type VideoReference,
  type ZoomFinding,
} from "@/studio/references/types";
import {
  type BackgroundStyle,
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CAPTION_SETTINGS,
  DEFAULT_CURSOR_SETTINGS,
  DEFAULT_FRAME_STYLE,
} from "@/studio/types";

/** Pauses longer than this were left in on purpose, not missed. */
const LONG_PAUSE_MS = 2500;
/** Captions in less of the video than this are titles or a single scene. */
const MIN_CAPTION_COVERAGE = 0.3;
/** A border this thin is a soft edge of the picture. */
const MIN_BORDER = 0.01;
const OUTLINE_WIDTH = 0.08;
const BOLD_WEIGHT = 800;
const NORMAL_WEIGHT = 600;
const SECOND_MS = 1000;

/** No video or thumbnail of the collection was read: nothing to copy. */
export class NothingMeasuredError extends Error {
  constructor() {
    super(
      "None of these videos has been read yet. Wait until one is ready, then make the style."
    );
    this.name = "NothingMeasuredError";
  }
}

/** One finding with the video it is from. */
interface Seen<T> extends Weighted<T> {
  reference: VideoReference;
  finding: Measured<T>;
}

type SeenList<T> = [Seen<T>, ...Seen<T>[]];

const isList = <T>(seen: Seen<T>[]): seen is SeenList<T> => seen.length > 0;

/** The sure findings of one kind. Null when fewer than half the videos have it. */
const seenIn = <T>(
  references: readonly VideoReference[],
  read: (measurement: ReferenceMeasurement) => Measured<T> | null | undefined
): SeenList<T> | null => {
  const seen: Seen<T>[] = [];
  for (const reference of references) {
    const finding = reference.measurement ? read(reference.measurement) : null;
    if (finding && finding.confidence >= MIN_CONFIDENCE) {
      seen.push({
        value: finding.value,
        weight: finding.confidence,
        reference,
        finding,
      });
    }
  }
  return isList(seen) && seen.length * 2 >= references.length ? seen : null;
};

const middle = <T>(seen: SeenList<T>, read: (value: T) => number): number =>
  weightedMedian(pickField(seen, read));

/** The middle of the colours that are there. */
const colorOf = <T>(
  seen: SeenList<T>,
  read: (value: T) => string | null,
  fallback: string
): string =>
  middleColor(
    pickField(seen, read).filter(
      (item): item is Weighted<string> => item.value !== null
    ),
    fallback
  );

const evidenceOf = <T>(
  seen: SeenList<T>,
  say: (value: T) => string
): StyleEvidence[] =>
  seen.map(({ value, reference, finding }) => {
    const moment = finding.moments.at(0);
    return {
      text: `${say(value)} in ${reference.title}`,
      referenceId: reference.id,
      atMs: moment?.atMs ?? 0,
      ...(moment?.frame ? { frame: moment.frame } : {}),
    };
  });

const buildPace = (seen: SeenList<PaceNumbers>): StylePart<PaceRule> => {
  const cutsPerMinute = middle(seen, (pace) => pace.cutsPerMinute);
  const pauses = pickField(seen, (pace) => pace.longestSilenceMs).filter(
    (item): item is Weighted<number> => item.value !== null && item.value > 0
  );
  const longest = pauses.length > 0 ? weightedMedian(pauses) : null;
  return {
    on: true,
    value: {
      cutsPerMinute: Math.round(cutsPerMinute * 10) / 10,
      hookCuts: Math.round(middle(seen, (pace) => pace.hookCuts)),
      maxSilenceMs:
        longest === null || longest > LONG_PAUSE_MS
          ? null
          : Math.round(longest),
      punchIn: cutsPerMinute > 0 ? DEFAULT_PUNCH_IN : 1,
    },
    evidence: evidenceOf(
      seen,
      (pace) => `${Math.round(pace.cutsPerMinute)} cuts a minute`
    ),
  };
};

const highlightOf = ({
  highlightBox,
  highlightColor,
}: CaptionFinding): CaptionStyle["highlight"] => {
  if (highlightColor === null) {
    return "none";
  }
  return highlightBox ? "box" : "color";
};

const sayCaptions = ({ reveal, wordsPerLine }: CaptionFinding): string => {
  const words = reveal === "word" ? 1 : Math.round(wordsPerLine);
  return words === 1 ? "Captions word by word" : `Captions of ${words} words`;
};

const buildCaptions = (
  seen: SeenList<CaptionFinding>
): StylePart<CaptionStyle> => {
  const defaults = pickCaptionStyle(DEFAULT_CAPTION_SETTINGS);
  const bold = vote(pickField(seen, (captions) => captions.bold));
  const outlined = vote(
    pickField(seen, ({ strokeColor }) => strokeColor !== null)
  );
  const plated = vote(pickField(seen, ({ plateColor }) => plateColor !== null));
  return {
    on: true,
    value: {
      ...defaults,
      position: vote(pickField(seen, ({ position }) => position)),
      size: middle(seen, ({ size }) => size),
      maxWordsPerLine: Math.round(
        middle(seen, ({ wordsPerLine }) => wordsPerLine)
      ),
      reveal: vote(pickField(seen, ({ reveal }) => reveal)),
      highlight: vote(pickField(seen, highlightOf)),
      font: bold ? "montserrat" : "inter",
      weight: bold ? BOLD_WEIGHT : NORMAL_WEIGHT,
      uppercase: vote(pickField(seen, ({ uppercase }) => uppercase)),
      textColor: colorOf(
        seen,
        ({ textColor }) => textColor,
        defaults.textColor
      ),
      highlightColor: colorOf(
        seen,
        ({ highlightColor }) => highlightColor,
        defaults.highlightColor
      ),
      strokeColor: colorOf(
        seen,
        ({ strokeColor }) => strokeColor,
        defaults.strokeColor
      ),
      strokeWidth: outlined ? OUTLINE_WIDTH : 0,
      plateColor: colorOf(
        seen,
        ({ plateColor }) => plateColor,
        defaults.plateColor
      ),
      plateOpacity: plated
        ? middle(seen, ({ plateOpacity }) => plateOpacity) ||
          defaults.plateOpacity
        : 0,
    },
    evidence: evidenceOf(seen, sayCaptions),
  };
};

const backgroundOf = (seen: SeenList<LayoutFinding>): BackgroundStyle => {
  const type = vote(pickField(seen, ({ background }) => background.type));
  if (type === "color") {
    return {
      type,
      color: colorOf(
        seen,
        ({ background }) =>
          background.type === "color" ? background.color : null,
        "#000000"
      ),
    };
  }
  if (type === "gradient") {
    // The two colours of a gradient belong together: the surest one is used.
    const [surest] = seen
      .filter(({ value }) => value.background.type === "gradient")
      .sort((a, b) => b.weight - a.weight);
    return surest.value.background;
  }
  return { type: "none" };
};

const sayLayout = ({ aspect, padding, camera }: LayoutFinding): string => {
  const words = [aspect === "auto" ? "Shape of the recording" : aspect];
  if (padding >= MIN_BORDER) {
    words.push(`${formatPercent(padding)} border`);
  }
  if (camera) {
    words.push("camera in the corner");
  }
  return words.join(", ");
};

const buildLayout = (seen: SeenList<LayoutFinding>): StylePart<LayoutRule> => {
  const padding = middle(seen, (layout) => layout.padding);
  const bordered = padding >= MIN_BORDER;
  const cameras = seen.flatMap(({ value: { camera }, weight }) =>
    camera ? [{ value: camera, weight }] : []
  );
  const [first, ...others] = cameras;
  const camera: WeightedList<NonNullable<LayoutFinding["camera"]>> | null =
    first && cameras.length * 2 >= seen.length ? [first, ...others] : null;
  return {
    on: true,
    value: {
      frame: {
        aspect: vote(pickField(seen, ({ aspect }) => aspect)),
        background: backgroundOf(seen),
        padding: bordered ? padding : 0,
        radius: bordered ? middle(seen, ({ radius }) => radius) : 0,
        shadow: bordered ? DEFAULT_FRAME_STYLE.shadow : 0,
      },
      camera: camera
        ? {
            ...DEFAULT_CAMERA_SETTINGS,
            shape: vote(pickField(camera, ({ shape }) => shape)),
            size: weightedMedian(pickField(camera, ({ size }) => size)),
            corner: vote(pickField(camera, ({ corner }) => corner)),
          }
        : { ...DEFAULT_CAMERA_SETTINGS },
      cursor: { ...DEFAULT_CURSOR_SETTINGS },
      keepCamera: camera === null,
      keepCursor: true,
    },
    evidence: evidenceOf(seen, sayLayout),
  };
};

const sayZooms = (zooms: ZoomFinding): string =>
  `${Math.round(zooms.zoomsPerMinute * 10) / 10} ${
    zooms.kind === "slow" ? "slow" : "quick"
  } zooms a minute, ${formatPercent(zooms.strength - 1)} closer`;

/** Slow pushes and quick punches have no middle: only the usual kind counts. */
const buildZooms = (seen: SeenList<ZoomFinding>): StylePart<ZoomRule> => {
  const kind = vote(pickField(seen, (zooms) => zooms.kind));
  const same = seen.filter(({ value }) => value.kind === kind);
  const usual = isList(same) ? same : seen;
  return {
    on: true,
    value: {
      scale: Math.round(middle(usual, ({ strength }) => strength) * 100) / 100,
      easeMs: Math.round(middle(usual, ({ durationMs }) => durationMs)),
    },
    evidence: evidenceOf(seen, sayZooms),
  };
};

const buildSound = (seen: SeenList<number>): StylePart<SoundRule> => ({
  on: true,
  value: { loudness: Math.round(weightedMedian(seen) * 10) / 10 },
  evidence: evidenceOf(
    seen,
    (loudness) => `${Math.round(loudness * 10) / 10} LUFS`
  ),
});

/** The loudness alone; a video without sound has none. */
const loudnessOf = ({
  sound,
}: ReferenceMeasurement): Measured<number> | null =>
  sound && sound.value.loudness !== null
    ? { ...sound, value: sound.value.loudness }
    : null;

const titlesIn = (references: readonly VideoReference[]): SeenTitle[] =>
  references.flatMap((reference) =>
    (reference.measurement?.titles ?? [])
      .filter(({ confidence }) => confidence >= MIN_CONFIDENCE)
      .map((finding) => {
        const moment = finding.moments.at(0);
        return {
          value: finding.value,
          weight: finding.confidence,
          evidence: {
            text: `Title for ${Math.round(finding.value.durationMs / SECOND_MS)} s in ${reference.title}`,
            referenceId: reference.id,
            atMs: moment?.atMs ?? 0,
            ...(moment?.frame ? { frame: moment.frame } : {}),
          },
        };
      })
  );

/** The style of the videos and the thumbnails that were read. */
export const buildEditStyle = (
  collectionId: string,
  references: readonly VideoReference[]
): EditStyle => {
  const read = references.filter(
    ({ status, measurement }) => status === "ready" && measurement
  );
  const thumbnail = buildThumbnail(references);
  if (read.length === 0 && !thumbnail) {
    throw new NothingMeasuredError();
  }
  const pace = seenIn(read, (measured) => measured.pace);
  const captions = seenIn(read, (measured) =>
    measured.captions &&
    measured.captions.value.coverage >= MIN_CAPTION_COVERAGE
      ? measured.captions
      : null
  );
  const layout = seenIn(read, (measured) => measured.layout);
  const zooms = seenIn(read, (measured) => measured.zooms);
  const sound = seenIn(read, loudnessOf);
  // Through the read of stored styles: every number ends inside its limits.
  const style = sanitizeEditStyle({
    pace: pace && buildPace(pace),
    captions: captions && buildCaptions(captions),
    layout: layout && buildLayout(layout),
    titles: buildTitles(titlesIn(read), read.length, DEFAULT_OPENING_TITLE_MS),
    zooms: zooms && buildZooms(zooms),
    sound: sound && buildSound(sound),
    thumbnail,
    collectionId,
  });
  if (!style) {
    throw new NothingMeasuredError();
  }
  return style;
};
