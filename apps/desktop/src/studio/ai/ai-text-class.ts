/**
 * The class PostHog's autocapture looks for: a click on an element that has
 * it, or sits inside one that has it, is not sent at all, and its text is
 * never read (posthog-js `autocapture.ts`, "ph-no-capture").
 */
export const POSTHOG_NO_CAPTURE_CLASS = "ph-no-capture";

/**
 * Class names on every element that shows text a local model produced
 * (transcript words, caption text). One constant, so privacy rules are added
 * in one place and reach every such element. It carries the PostHog
 * exclusion: without it a click on a transcript word would send that word to
 * analytics as the clicked element's text.
 */
export const AI_TEXT_CLASS = `bs-ai-text ${POSTHOG_NO_CAPTURE_CLASS}`;
