import type { Metadata } from "next";
import { LudoRoomClient } from "@/components/ludo/LudoRoomClient";

interface LudoRoomPageProps {
  params: Promise<{ code: string }>;
}

export async function generateMetadata({
  params,
}: LudoRoomPageProps): Promise<Metadata> {
  const { code } = await params;
  return {
    title: `Ludo · Room ${decodeURIComponent(code).toUpperCase()}`,
    description: "Live Ludo room with seats, text chat and voice chat.",
  };
}

export default async function LudoRoomPage({ params }: LudoRoomPageProps) {
  const { code } = await params;
  return <LudoRoomClient code={decodeURIComponent(code).toUpperCase()} />;
}
