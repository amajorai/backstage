"use client";

import { useState } from "react";
import { Act } from "./acts/act-frame";
import { CrewNotes, CueSheet } from "./acts/crew";
import { CutDemo } from "./acts/cut-demo";
import { PosterDemo } from "./acts/poster-demo";
import { RecorderDemo } from "./acts/recorder-demo";

// ─── The four acts ────────────────────────────────────────────────────
export function Acts() {
  const [note, setNote] = useState(0);
  const [run, setRun] = useState(0);

  return (
    <>
      <Act
        direction="Lights up on a desktop. Nothing is rehearsed."
        index={0}
        lead="Record the whole screen, one window, or just a corner of it. Add your camera and your voice. The recorder bar stays out of the shot."
        points={[
          "Screen, window or area",
          "Camera, microphone and system audio on separate tracks",
          "The cursor is recorded on its own track, so zooms and smoothing come later",
          "Every take lands in your gallery, ready to cut",
        ]}
        tryLine="Try it: pick a source, then press record"
      >
        <RecorderDemo />
      </Act>

      <Act
        direction="The same recording, now with a director."
        flip
        index={1}
        lead="Zooms follow your clicks. The cursor glides instead of twitching. Give the frame a background, some padding and a soft shadow, then trim the dull parts on the timeline."
        points={[
          "Automatic zooms on clicks, editable on their own track",
          "Cursor smoothing",
          "Backgrounds, padding, rounded corners and shadow",
          "Split, trim, undo and autosave",
          "Export runs on your machine",
        ]}
        tryLine="Try it: drag the sliders, switch the zoom off"
      >
        <CutDemo />
      </Act>

      <Act
        direction="Enter the thumbnail, centre stage."
        index={2}
        lead="A layer editor for thumbnails, posters and carousels. Cut out a subject in one click, generate a backdrop on your own Gemini key, and pull a clean still from any video."
        points={[
          "Real layers: group, lock, align and distribute",
          "Background removal on your device, with no upload",
          "AI backdrops on your own Gemini key",
          "Full-resolution stills from MP4 and MOV",
          "Export PNG, JPEG, WebP, GIF and APNG",
        ]}
        tryLine="Try it: pull the layers apart, cut out the subject"
      >
        <PosterDemo />
      </Act>

      <Act
        direction="A voice on the headset: standing by."
        extra={
          <CrewNotes
            active={note}
            onPick={(index) => {
              setNote(index);
              setRun(run + 1);
            }}
          />
        }
        flip
        index={3}
        lead="Backstage has a stage door for agents. Claude Code, anything built on the Claude Agent SDK, and Ryu can walk in and work the same tools you do. You give the note. They run the cues."
        onStage={false}
        points={[
          "One set of tools for recording, video and images",
          "A local connection on your own machine, locked with a token",
          "Works with Claude Code, the Claude Agent SDK and Ryu",
        ]}
        tryLine="Try it: give the crew a note"
      >
        <CueSheet active={note} run={run} />
      </Act>
    </>
  );
}
