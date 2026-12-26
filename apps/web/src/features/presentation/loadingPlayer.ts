// Vite gives the entry document and the workspace identical, cacheable asset URLs.
export const loadingMedia = {
  entry: {
    motion: new URL("./loading-art/first-visit.webp?no-inline", import.meta.url).href,
    still: new URL("./loading-art/first-visit-still.webp?no-inline", import.meta.url).href,
  },
  switch: {
    motion: new URL("./loading-art/page-switch.webp?no-inline", import.meta.url).href,
    still: new URL("./loading-art/page-switch-still.webp?no-inline", import.meta.url).href,
  },
} as const;
