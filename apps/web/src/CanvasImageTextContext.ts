import { createContext } from "react";
import type { CanvasImageText } from "./canvasImageText";

export const CanvasImageTextContext = createContext<{
  enabled: boolean;
  values: Record<string, CanvasImageText>;
  onRecognized: (key: string, value: CanvasImageText) => void;
} | null>(null);
