// Bounded, read-only .d2s inspection worker. The bytes are processed here,
// off the main thread, and never leave the browser: the worker answers with a
// structural verdict or a specific refusal, and no character data is ever
// produced while no Reimagined profile is verified (see d2s.js).
import { decodeD2s } from "./d2s.js";

onmessage = async (e) => {
  const { seq, bytes } = e.data;
  try {
    const preview = await decodeD2s(bytes);
    postMessage({ seq, ok: true, preview });
  } catch (err) {
    postMessage({ seq, ok: false, error: err instanceof Error ? err.message : "Unreadable save." });
  }
};
