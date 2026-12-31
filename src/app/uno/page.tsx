import type { Metadata } from "next";
import { UnoOverview } from "@/components/uno/UnoOverview";

export const metadata: Metadata = {
  title: "UNO",
  description:
    "Play classic UNO for 2–10 players with bots, pass-and-play and live multiplayer rooms with text and voice chat.",
};

export default function UnoPage() {
  return <UnoOverview />;
}
