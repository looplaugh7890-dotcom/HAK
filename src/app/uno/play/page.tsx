import type { Metadata } from "next";
import { UnoLocalGame } from "@/components/uno/UnoLocalGame";

export const metadata: Metadata = {
  title: "UNO · Local table",
  description:
    "Play UNO on this device with 2–10 seats: bots on easy, medium or hard, or pass-and-play with friends.",
};

export default function UnoPlayPage() {
  return <UnoLocalGame />;
}
