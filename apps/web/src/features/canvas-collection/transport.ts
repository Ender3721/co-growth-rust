import { canvasCardCreateRequestSchema, canvasCollectionStatusResponseSchema, cardEditorCreateResponseSchema } from "@co-growth/contracts/card-editor";
import { api, post } from "../../api";
import type { CanvasCollectionTransport } from "./contracts";

export const canvasCollectionTransport: CanvasCollectionTransport = {
  async read(canvasId, signal) {
    return canvasCollectionStatusResponseSchema.parse(await api(`/canvases/${encodeURIComponent(canvasId)}/collection-status`, { signal }));
  },
  async create(input) {
    // Validate without replacing the historical payload with schema defaults.
    canvasCardCreateRequestSchema.parse(input);
    return cardEditorCreateResponseSchema.parse(await post("/cards", input));
  }
};
