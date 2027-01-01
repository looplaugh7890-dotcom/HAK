import type { Metadata } from "next";
import { DoodleLobby } from "@/components/doodlerush/DoodleLobby";

export const metadata: Metadata = {
  title: "DoodleRush — Live drawing & guessing",
  description:
    "Private real-time drawing and guessing rooms for 2–10 real players. Draw with brush, eraser, fill, undo and redo while everyone races to guess the word.",
};

export default function DoodleRushPage() {
  return <DoodleLobby />;
}
