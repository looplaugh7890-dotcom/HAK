import type { Metadata } from "next";
import { GamePicker } from "@/components/home/GamePicker";

export const metadata: Metadata = {
  title: "Choose a game",
  description:
    "Play Chess with Stockfish analysis and mate puzzles, Ludo with friends and bots, or Checkers with mandatory captures and live rooms.",
};

export default function Home() {
  return <GamePicker />;
}
