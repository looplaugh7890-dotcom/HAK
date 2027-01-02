import type { Metadata } from "next";
import { SnakeOverview } from "@/components/snake/SnakeOverview";

export const metadata: Metadata = {
  title: "Snakes & Ladders",
  description:
    "Play classic Snakes & Ladders with 2-4 players, bots, pass-and-play and live multiplayer rooms with text and voice chat.",
};

export default function SnakeAndLaddersPage() {
  return <SnakeOverview />;
}
