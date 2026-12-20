"use client";

import { useLiveRefresh } from "./useLiveRefresh";

/**
 * Keeps a customer's tracking page current.
 *
 * This page's own comment has claimed since it was written that it
 * "refreshes itself every 20 seconds". It never did. Somebody who paid and
 * then stood watching it saw "sent to the kitchen" until they gave up and
 * pulled the page down by hand — which, for the one screen whose entire
 * job is answering "how long?", made it useless at the moment it mattered.
 *
 * No sound here, deliberately. The customer arrives on this page by a
 * redirect straight after paying, so the browser has had no tap from them
 * and would refuse to play anything anyway — and they are holding the
 * phone and looking at it. The ring and the rail changing under their
 * thumb is the notification.
 *
 * Renders nothing. A tracking page that flashed "updating…" every twenty
 * seconds would make a calm screen look busy and broken.
 */
export function LiveOrder({
  orderNumber,
  version,
  intervalMs,
}: {
  orderNumber: string;
  /**
   * The order's state as the server drew this page.
   *
   * Without it the first poll becomes the baseline, and a kitchen that
   * accepts in the twenty seconds after someone pays — which is most of
   * them — is never noticed. The page then sits on "Sent to the kitchen"
   * for as long as the customer is willing to look at it.
   */
  version: string;
  intervalMs: number;
}) {
  useLiveRefresh<{ v: string }>({
    endpoint: `/api/orders/${encodeURIComponent(orderNumber)}/pulse`,
    intervalMs,
    initialVersion: version,
  });
  return null;
}
