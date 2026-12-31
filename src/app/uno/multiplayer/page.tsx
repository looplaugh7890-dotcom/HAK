import type { Metadata } from "next";
import { UnoLobby } from "@/components/uno/UnoLobby";

export const metadata: Metadata = {
  title: "UNO · Multiplayer",
  description:
    "Create or join a private UNO room for up to 10 players with bots, text chat and voice chat.",
};

export default function UnoMultiplayerPage() {
  return <UnoLobby />;
}
