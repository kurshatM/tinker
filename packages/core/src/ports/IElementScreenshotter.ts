// IElementScreenshotter — captures a cropped screenshot of one DOM element.
// Distinct from `IScreenshotter`, which abstracts whole-tab capture for the
// AI verifier/sharpener. This port lives content-side: implementations need
// an `Element` reference, which only exists in the page's main world.

export interface IElementScreenshotter {
  /**
   * Capture a screenshot of `target` and return it as a PNG Blob. Typical
   * implementation: read the element's bounding rect, ask the background to
   * capture the visible tab, post the capture + rect to the screenshot
   * post-process worker for cropping, and return the cropped result.
   *
   * Resolves to a Blob even when the underlying capture pipeline returns a
   * dataURL — callers want the binary form so they can hand it directly to
   * `IEditorPanel.open(screenshot, …)`.
   */
  capture(target: Element): Promise<Blob>;
}
