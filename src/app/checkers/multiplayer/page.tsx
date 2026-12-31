import type { Metadata } from "next";
import { CheckersLobby } from "@/components/checkers/CheckersLobby";

export const metadata: Metadata = {
  title: "Checkers · Multiplayer",
  description:
    "Create or join a private Checkers room with bots, text chat and voice chat.",
};

export default function CheckersMultiplayerPage() {
  return <CheckersLobby />;
}
