/** A viewport-relative box in host-document pixels. */
export type Rect = {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
};

export function getRect(
  element: Element,
  frame: HTMLIFrameElement | null
): Rect {
  const rect = element.getBoundingClientRect();
  const frameRect = frame?.getBoundingClientRect();

  return {
    top: rect.top + (frameRect ? frameRect.top : 0),
    left: rect.left + (frameRect ? frameRect.left : 0),
    width: rect.width,
    height: rect.height,
  };
}
