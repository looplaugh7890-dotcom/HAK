import type { Metadata } from "next";
import { LudoOverview } from "@/components/ludo/LudoOverview";

export const metadata: Metadata = {
  title: "Ludo",
  description:
    "Play classic Ludo with 2–4 players, bots, pass-and-play and live multiplayer rooms with text and voice chat.",
};

export default function LudoPage() {
  return <LudoOverview />;
}
