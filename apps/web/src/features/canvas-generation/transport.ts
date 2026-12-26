import { postStream } from "../../api";
import type { Answer, GenerationTransport } from "./contracts";
export const canvasGenerationTransport: GenerationTransport = {
  stream: (path, body, progress, signal) => postStream<Answer>(path, body, progress, signal)
};
