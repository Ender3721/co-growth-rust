export type CanvasImageDimensions = { width: number; height: number };

export function readCanvasImageDimensions(url: string): Promise<CanvasImageDimensions | undefined> {
  if (typeof Image === "undefined") return Promise.resolve(undefined);
  return new Promise(resolve => {
    const image = new Image();
    const finish = (dimensions?: CanvasImageDimensions) => {
      clearTimeout(timeout);
      image.onload = image.onerror = null;
      image.removeAttribute("src");
      resolve(dimensions);
    };
    // Unknown formats and unavailable clipboard URLs must not block importing.
    const timeout = setTimeout(() => finish(), 3000);
    image.referrerPolicy = "no-referrer";
    image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0
      ? { width: image.naturalWidth, height: image.naturalHeight } : undefined);
    image.onerror = () => finish();
    image.src = url;
  });
}

export function canvasImageCardSize(images: readonly (CanvasImageDimensions | undefined)[]) {
  const valid = images.filter((image): image is CanvasImageDimensions => Boolean(image
    && Number.isFinite(image.width) && Number.isFinite(image.height) && image.width > 0 && image.height > 0));
  if (!valid.length) return undefined;
  const width = Math.ceil(Math.max(240, Math.min(800, Math.max(...valid.map(image => image.width)) + 32)));
  const imageHeight = valid.reduce((height, image) => height + image.height * Math.min(1, (width - 32) / image.width), 0)
    + Math.max(0, valid.length - 1) * 12;
  // Height includes normal-mode controls, as required by canvasCardLayout.
  // Very long images scroll at readable width instead of shrinking to fit.
  return { width, height: Math.ceil(Math.max(360, Math.min(1200, imageHeight + 240))) };
}
