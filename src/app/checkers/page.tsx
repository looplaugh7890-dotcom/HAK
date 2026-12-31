import type { Metadata } from "next";
import { CheckersOverview } from "@/components/checkers/CheckersOverview";

export const metadata: Metadata = {
  title: "Checkers",
  description:
    "Play classic English draughts with bots, pass-and-play and live multiplayer rooms with text and voice chat.",
};

export default function CheckersPage() {
  return <CheckersOverview />;
}
