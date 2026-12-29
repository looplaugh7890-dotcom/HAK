import type { Metadata } from "next";
import { LudoLobby } from "@/components/ludo/LudoLobby";

export const metadata: Metadata = {
  title: "Ludo · Multiplayer",
  description:
    "Create or join a private Ludo room for 2–4 players with bots, text chat and voice chat.",
};

export default function LudoMultiplayerPage() {
  return <LudoLobby />;
}
