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
removeReference(collectionId, referenceId); retryReference(collectionId, referenceId); deleteCollection(collectionId)
makeStyle(collectionId: string, name?: string): Promise<Preset<EditStyle>>
frameUrl(referenceId: string, name: string): Promise<string>
```
