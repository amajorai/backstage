import { removeBackground } from "@imgly/background-removal";
import { env } from "onnxruntime-web";
import ortWasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url";

// The package points ONNX Runtime at the runtime files of its own version on
// its server. The app has a newer ONNX Runtime, which those files do not fit
// ("_OrtGetInputOutputMetadata is not a function"), so the paths stay on the
// file that comes with the app.
Object.defineProperty(env.wasm, "wasmPaths", {
  get: () => ({ wasm: ortWasmUrl }),
  set: () => undefined,
});

self.onmessage = async (
  event: MessageEvent<{ imageData: string; model?: string }>
) => {
  try {
    const { imageData, model } = event.data;

    const response = await fetch(imageData);
    const blob = await response.blob();

    const resultBlob = await removeBackground(
      blob,
      model ? { model: model as "isnet" | "isnet_fp16" | "isnet_quint8" } : {}
    );

    // Convert result back to data URL
    const reader = new FileReader();
    const resultDataUrl = await new Promise<string>((resolve, reject) => {
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(resultBlob);
    });

    self.postMessage({ success: true, dataUrl: resultDataUrl });
  } catch (error) {
    self.postMessage({ success: false, error: String(error) });
  }
};
