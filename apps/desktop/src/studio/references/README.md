# References and styles (issue #352)

Who calls whom. Each row is one owner; the types are fixed in
`references/types.ts`, `presets/edit-style/types.ts` and
`lib/native-reference.ts`.

| Files | What they do |
| --- | --- |
| `src-tauri/src/studio/reference*.rs` | ffmpeg: scene scores, stills, pauses, loudness |
| `references/measure/*` | `measureReference(raw, { loadFrame, findText, signal })` gives a `ReferenceMeasurement` |
| `references/text-finder/*` | `findText(image, { signal })` gives the words in one still |
| `presets/edit-style/*` | style from measurements, apply, check, save, export, import |
| `references/references-store.ts`, `reading-queue.ts`, `reference-actions.ts` | collections, background reading, add and remove |
| `references/links/*` | links: find them in a text, ask YouTube about them, the user's agreement, and Gemini watching them (`watch-queue.ts`) |
| `references/components/*` | the References page; `components/edit-style-section.tsx` in the editor |

```ts
// references/text-finder/index.ts
interface TextBox { text: string; confidence: number; x: number; y: number; width: number; height: number } // fractions of the picture, one box per line of words
findText(image: ImageData, options?: { signal?: AbortSignal }): Promise<TextBox[]>

// references/measure/index.ts
measureReference(raw: RawReference, deps: {
  loadFrame: (name: string) => Promise<ImageData>;
  findText: typeof findText;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}): Promise<ReferenceMeasurement>

// presets/edit-style/build.ts
buildEditStyle(collectionId: string, references: readonly VideoReference[]): EditStyle
// presets/edit-style/apply.ts
applyEditStyle(edit: VideoEdit, style: EditStyle, context: StyleContext): VideoEdit   // pure; switched-off parts are skipped
// presets/edit-style/check.ts
checkEdit(edit: VideoEdit, style: EditStyle, context: StyleContext): StyleCheck[]
// presets/edit-style/apply.ts
interface StyleContext { project: StudioProject; silences: TimeRange[]; words: TranscriptWord[]; createId: () => string }

// presets/edit-style/edit-style-actions.ts
readStyleContext(editor: VideoEditorStore, style: EditStyle): Promise<StyleContext>
applyEditStyleToEditor(editor, style, parts?: StylePartKey[]): Promise<StyleCheck[]>  // one undo step

// presets/edit-style/share.ts
exportEditStyle(preset): string; importEditStyle(text: string): { name: string; value: EditStyle }

// presets/edit-style/edit-style-store.ts
useEditStylesStore   // createPresetStore, key "editStyles"

// references/references-store.ts
useReferenceCollectionsStore   // createPresetStore, key "referenceCollections"

// references/reference-actions.ts
addReferenceFiles(args: { collectionId: string | null; collectionName?: string; files: { path: string; title?: string }[] }): Promise<{ collectionId: string; added: VideoReference[]; skipped: number }>
addReferenceLinks(args: { collectionId: string | null; collectionName?: string; links: NewLink[] })   // same answer; sends nothing by itself
addFileToLink(collectionId, referenceId, path)   // the link becomes a file reference
removeReference(collectionId, referenceId); retryReference(collectionId, referenceId); deleteCollection(collectionId)
frameUrl(referenceId: string, name: string): Promise<string>

// references/make-style.ts
makeStyle(collectionId: string, name?: string): Promise<Preset<EditStyle>>
```

## More with a style

| Files | What they do |
| --- | --- |
| `presets/edit-style/mix.ts` | `takePart`: a part as another style has it |
| `presets/edit-style/refine.ts`, `references/refine-style.ts` | update a style from its collection |
| `presets/edit-style/default-style.ts` | the style of new videos (`defaultEditStyleId` in the app settings) |
| `presets/edit-style/apply-to-projects.ts` | several videos at once, one result for each |
| `presets/edit-style/zoom-rule.ts`, `references/measure/zooms.ts`, `picture-scale.ts` | zooms |
| `presets/edit-style/sound-rule.ts`, `loudness.ts`, `video-sound.ts` | loudness of the voice |
| `references/thumbnail-actions.ts`, `thumbnail-picture.ts`, `measure/thumbnail.ts` | measure the thumbnail of a reference |
| `presets/edit-style/thumbnail-rule.ts`, `thumbnail-text.ts`, `thumbnail-preview.ts` | the thumbnail part on an open image: preview, then one undo step |
| `presets/edit-style/thumbnail-prompt.ts` | the thumbnail part in words, for an AI image |

Rules that must stay:

- A part the user or an agent set carries `changed: true`. An update from the
  videos leaves it alone unless the user says otherwise. Styles changed
  before this mark existed do not have it.
- `zooms` and `sound` are optional in a style and in a measurement. Missing
  in a measurement means nobody looked; null means nothing was found.
- The zoom rule never adds a zoom, and leaves the closer shots of the pace
  (`fromStyle`) alone.
- A closed video is changed on disk with its edit from before in
  `StudioProject.savedUndo`. The editor takes it out when it opens, as its
  first undo step. An open video always goes through its own editor.
- The default style is applied after the editor opened. When it fails, the
  video stays as it was recorded.

- The thumbnail part is for images only. Code for videos goes over
  `VIDEO_PART_KEYS`, code for the whole style over `STYLE_PART_KEYS`.
- The picture of a thumbnail is never kept or sent: only numbers and colours.
  An AI image gets the words of `thumbnailPrompt`, shown before sending.
- The person or thing in front is found with the local background remover,
  never with `lib/bg-removal-pipeline.ts`, which can send a picture to Gemini.

## Links

A reference is a file or a link (`VideoReference.source`). Files and links
have their own lines, so files never wait for the internet. Backstage never
downloads a video. Rules that must stay:

- A link goes to Gemini only when `mayWatchLinks()` is true, asked right
  before sending. Only `components/watch-consent-dialog.tsx` and
  `components/links-note.tsx` change that answer. Agent tools only read it.
- A video YouTube calls unlisted or private is added as failed with the
  reason, so its link is only sent when the user presses Try again.
- The answer of Gemini is checked strictly in `links/read-answer.ts`: a part
  with a bad value is dropped whole, and nothing in it is surer than 0.6.
- A link of another site has no `videoId`. It waits for its file.
