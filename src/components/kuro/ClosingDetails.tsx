"use client";

import type { ReactNode } from "react";

/**
 * A <details> panel that shuts when something inside it is submitted.
 *
 * The shop picker was built on the assumption that choosing a shop closes
 * the panel on its own, "because choosing re-renders the page". It does not.
 * `open` is state the browser owns, set when somebody taps the summary; the
 * server never sends it and a soft re-render never clears it. So the panel
 * stayed open over the page after a shop was picked, and the only way to
 * shut it was to go back and tap the same spot again — which reads as a
 * dropdown that ignored you.
 *
 * Submit events bubble, so one handler on the wrapper catches whichever of
 * the three shop forms was used. The panel shuts in the same tick as the
 * tap, before the server action has even come back, which is right: the
 * customer has made their choice and the list has nothing left to say.
 *
 * **Still works with no JavaScript.** This is the only part of the picker
 * that needs any, and when there is none the form does a full page POST and
 * the fresh HTML comes back with no `open` attribute — closed, the long way
 * round. That matters for somebody outside the shop at one in the morning
 * on a bad connection, which is the whole reason the picker was built out
 * of plain forms in the first place.
 */
export function ClosingDetails({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <details
      className={className}
      onSubmit={(event) => {
        // currentTarget is the <details> itself, not the form that was
        // submitted. Setting the property rather than the attribute, so the
        // browser closes it immediately.
        event.currentTarget.open = false;
      }}
    >
      {children}
    </details>
  );
}
