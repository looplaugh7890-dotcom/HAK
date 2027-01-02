import type { Metadata } from "next";
import { SnakeLocalGame } from "@/components/snake/SnakeLocalGame";

export const metadata: Metadata = {
  title: "Snakes & Ladders · Local table",
  description:
    "Play Snakes & Ladders on this device with friends or bots at a quick, normal or relaxed pace.",
};

export default function SnakeAndLaddersPlayPage() {
  return <SnakeLocalGame />;
}
