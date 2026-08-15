"use client";

import { Component, Suspense, type ReactNode } from "react";

/**
 * Isolates an OPTIONAL art asset (environment lighting, cloud textures, anything
 * that can suspend on a remote fetch or throw during init) so its failure degrades
 * gracefully to "not rendered" instead of bubbling to WebglBoundary and forcing the
 * whole renderer into the CSS fallback.
 *
 *   - Suspense(fallback=null): a suspended remote fetch shows nothing, never throws up.
 *   - Local error boundary(→null): a load rejection / init throw is swallowed HERE.
 *
 * The renderer itself keeps running; you just lose that one cosmetic layer.
 */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

export function ArtLayer({ children }: { children: ReactNode }) {
  return (
    <Boundary>
      <Suspense fallback={null}>{children}</Suspense>
    </Boundary>
  );
}
