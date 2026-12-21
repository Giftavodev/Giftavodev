/**
 * Clamp the backing buffer, never the CSS viewport or the camera aspect.
 * Keep the shared canvases within a pixel budget on retina, 4K and ultrawide
 * screens, including changes of display during a session.
 */
export function pixelRatio(
  width: number,
  height: number,
  requested: number,
  maxPixels: number,
) {
  return Math.min(
    requested,
    Math.sqrt(maxPixels / Math.max(1, width * height)),
    8192 / Math.max(width, height, 1),
  );
}
