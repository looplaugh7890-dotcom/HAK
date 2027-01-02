import type { Metadata } from "next";
import { SnakeLobby } from "@/components/snake/SnakeLobby";

export const metadata: Metadata = {
  title: "Snakes & Ladders · Multiplayer",
  description:
    "Create or join a private Snakes & Ladders room for 2-4 players with bots, text chat and voice chat.",
};

export default function SnakeAndLaddersMultiplayerPage() {
  return <SnakeLobby />;
}
