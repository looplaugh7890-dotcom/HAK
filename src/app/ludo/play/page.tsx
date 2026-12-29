import type { Metadata } from "next";
import { LudoLocalGame } from "@/components/ludo/LudoLocalGame";

export const metadata: Metadata = {
  title: "Ludo · Local table",
  description:
    "Play Ludo on this device with friends or bots on easy, medium and hard.",
};

export default function LudoPlayPage() {
  return <LudoLocalGame />;
}
