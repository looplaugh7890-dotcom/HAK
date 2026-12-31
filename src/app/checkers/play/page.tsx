import type { Metadata } from "next";
import { CheckersLocalGame } from "@/components/checkers/CheckersLocalGame";

export const metadata: Metadata = {
  title: "Checkers · Local table",
  description:
    "Play Checkers on this device with a friend or a bot on easy, medium and hard.",
};

export default function CheckersPlayPage() {
  return <CheckersLocalGame />;
}
