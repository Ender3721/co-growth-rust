/** A background open request may replace only an untouched, idle editor. */
export type CanvasRemoteUpdateState = {
  activeId: string;
  incomingId: string;
  currentVersion: number;
  incomingVersion: number;
  dirty: boolean;
  hasLocalMutation: boolean;
  revision: number;
  savedRevision: number;
  stateMatchesSnapshot: boolean;
  pendingEditor: boolean;
  pendingHistory: boolean;
  busy: boolean;
  interacting: boolean;
};

export function canApplyCanvasRemoteUpdate(state: CanvasRemoteUpdateState) {
  return state.activeId === state.incomingId
    && state.incomingVersion >= state.currentVersion
    && !state.dirty && !state.hasLocalMutation
    && state.revision === state.savedRevision && state.stateMatchesSnapshot
    && !state.pendingEditor && !state.pendingHistory && !state.busy && !state.interacting;
}
