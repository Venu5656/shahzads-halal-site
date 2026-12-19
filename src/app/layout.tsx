import type { Metadata, Viewport } from "next";
import "./globals.css";

/*
 * About the business, not about one shop.
 *
 * This named New Brunswick, so every tab on the site said New Brunswick to
 * somebody who had chosen Paterson. It is NOT driven by the shop cookie, on
 * purpose: a title that changes per visitor is a title a search engine
 * indexes at random, and the honest answer for a page about three shops is
 * all three.
 */
export const metadata: Metadata = {
  title: "Shahzad's Halal Food · New Brunswick, Sayreville & Paterson",
  description:
    "Halal platters over rice, gyros and cheesesteaks, cooked to order. Three counters in New Jersey, open daily until 3 AM.",
  icons: { icon: "/img/logo.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0a0908",
};

/**
 * The root layout, now that ordering belongs to DoorDash.
 *
 * It used to carry the cart — a provider, a panel and the whole menu index —
 * because a cart has to survive navigation between the homepage, the menu and
 * an item page. None of that exists any more: the site shows the food and
 * hands the customer to DoorDash to order, so there is nothing to hold.
 *
 * It also no longer loads the signed-in user on every single request. Only the
 * manager area needs to know who is looking, and it asks for itself.
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
