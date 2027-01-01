// What can hear him on his own device (docs/conversacion.md §3.7, D-187), by the name each is packed under: what it is
// called and what it is best at. Their files are in the apps (voice.cjs, Voice.kt).

const EARS: Record<string, { title: string; about: "ultra" | "v3" | "tiny" }> = {
  "sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8": { title: "Parakeet Ultra", about: "ultra" },
  "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8": { title: "Parakeet v3", about: "v3" },
  "sherpa-onnx-tiny-asr-zipformer-es-int8": { title: "TinyASR", about: "tiny" },
};

/** One that this page does not know, of an app from after, is called by its name. */
export const earsTitle = (id: string): string => EARS[id]?.title ?? id;
export const earsAbout = (id: string) => EARS[id]?.about ?? null;
