# Third party notices: local AI models and caption fonts

Backstage's video editor runs these models on the user's PC. Audio, video,
transcripts and captions are processed locally and never uploaded.

## NVIDIA Parakeet TDT 0.6B v3 (transcription)

Transcription by NVIDIA Parakeet TDT 0.6B v3 (CC BY 4.0, ONNX conversion by
ysdede): https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3

- Model: NVIDIA Parakeet TDT 0.6B v3 by NVIDIA, licensed under the Creative
  Commons Attribution 4.0 International License (CC BY 4.0):
  https://creativecommons.org/licenses/by/4.0/
- ONNX files: https://huggingface.co/ysdede/parakeet-tdt-0.6b-v3-onnx, pinned to
  revision `e5356bf6e24bdb7a269536b0e9e7869bc034b893`. Provenance as stated in
  that repo's ATTRIBUTION.md: converted from `istupakov/parakeet-tdt-0.6b-v3-onnx`
  (snapshot `8f23f0c03c8761650bdb5b40aaf3e40d2c15f1ce`); the fp16 models are
  derived from the fp32 models with an fp16 cast fix for ONNX Runtime; the
  `nemo128.onnx` preprocessor was rebuilt from onnx-asr.
- Changes made by Backstage: none. The files are downloaded from Hugging Face on
  first use and cached on the PC; they are not part of this app.
- Runtime: package `parakeet.js` (https://github.com/ysdede/parakeet.js),
  MIT License, Copyright (c) 2025 Yunus Seyhan Dede.

## Uhm by Desert Ant Labs (filler words)

Filler-word detection (Uhm) by Desert Ant Labs: https://desertant.com

- Uhm through the SDK package `@desert-ant-labs/uhm` with
  `@desert-ant-labs/core` (and LiteRT.js, `@litertjs/core`).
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
  https://huggingface.co/desert-ant-labs/uhm/blob/main/THIRD_PARTY_NOTICES.md

## Silero VAD (silence detection)

- Model file `public/models/silero-vad/silero_vad.onnx`, from
  https://github.com/snakers4/silero-vad, shipped with the app. Used for
  silence detection through ONNX Runtime Web.
- MIT License, Copyright (c) 2020-present Silero Team. The full license text
  is in `public/models/silero-vad/LICENSE`.

## PP-OCR (words in reference videos)

- Model files in `public/models/pp-ocr/`, from
  https://huggingface.co/PaddlePaddle/PP-OCRv6_tiny_det_onnx and
  https://huggingface.co/PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx,
  shipped with the app. Used through ONNX Runtime Web.
- Apache License 2.0, Copyright (c) 2016 PaddlePaddle Authors. The full
  license text is in `public/models/pp-ocr/LICENSE`.

## ONNX Runtime Web

- Package `onnxruntime-web`, https://github.com/microsoft/onnxruntime.
- MIT License, Copyright (c) Microsoft Corporation.

## Caption fonts

The caption fonts are shipped with the app through the Fontsource packages
(https://fontsource.org), used unmodified. Each font is licensed under the SIL
Open Font License 1.1: https://openfontlicense.org

- Inter (`@fontsource-variable/inter`), Copyright 2020 The Inter Project
  Authors: https://github.com/rsms/inter
- Montserrat (`@fontsource-variable/montserrat`), Copyright 2011 The Montserrat
  Project Authors: https://github.com/JulietaUla/Montserrat
- Nunito (`@fontsource-variable/nunito`), Copyright 2014 The Nunito Project
  Authors: https://github.com/googlefonts/nunito
- Playfair Display (`@fontsource-variable/playfair-display`), Copyright 2017
  The Playfair Display Project Authors:
  https://github.com/clauseggers/Playfair
- Anton (`@fontsource/anton`), Copyright 2020 The Anton Project Authors:
  https://github.com/googlefonts/AntonFont
- Bebas Neue (`@fontsource/bebas-neue`), Copyright 2010 Dharma Type:
  https://github.com/dharmatype/Bebas-Neue
