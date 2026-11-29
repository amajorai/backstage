# Third party notices: local AI models

Backstage's video editor runs these models on the user's PC. Audio, video,
transcripts and captions are processed locally and never uploaded.

## Voz and Uhm by Desert Ant Labs

Transcription (Voz) and filler-word detection (Uhm) by Desert Ant Labs:
https://desertant.com

- Voz (speech to text with word times) through the SDK package
  `@desert-ant-labs/voz`, and Uhm (filler word detection) through
  `@desert-ant-labs/uhm`, both with `@desert-ant-labs/core`.
- Licensed under the Desert Ant Labs Source-Available License:
  https://license.desertant.com. Terms of Service: https://license.desertant.com/terms.
  Attribution: https://license.desertant.com/attribution.
- The SDK packages are used unmodified. Their model files are downloaded by the
  SDK from Desert Ant Labs' own host on first use and are not part of this app.
- The SDK sends a License Check about once a month per device and per new
  model (no audio and no text).
- Third party notices of the SDK:
  https://github.com/Desert-Ant-Labs/desert-ant-core/blob/main/THIRD_PARTY_NOTICES.md
- Third party notices of the weights:
  https://huggingface.co/desert-ant-labs/voz/blob/main/THIRD_PARTY_NOTICES.md and
  https://huggingface.co/desert-ant-labs/uhm/blob/main/THIRD_PARTY_NOTICES.md

## Silero VAD

- Model file `public/models/silero-vad/silero_vad.onnx`, from
  https://github.com/snakers4/silero-vad, shipped with the app. Used for
  silence detection through ONNX Runtime Web.
- MIT License, Copyright (c) 2020-present Silero Team. The full license text
  is in `public/models/silero-vad/LICENSE`.

## ONNX Runtime Web

- Package `onnxruntime-web`, https://github.com/microsoft/onnxruntime.
- MIT License, Copyright (c) Microsoft Corporation.
