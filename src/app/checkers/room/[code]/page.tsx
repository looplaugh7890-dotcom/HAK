import type { Metadata } from "next";
import { CheckersRoomClient } from "@/components/checkers/CheckersRoomClient";

interface CheckersRoomPageProps {
  params: Promise<{ code: string }>;
}

export async function generateMetadata({
  params,
}: CheckersRoomPageProps): Promise<Metadata> {
  const { code } = await params;
  return {
    title: `Checkers · Room ${decodeURIComponent(code).toUpperCase()}`,
    description: "Live Checkers room with seats, text chat and voice chat.",
  };
}

export default async function CheckersRoomPage({
  params,
}: CheckersRoomPageProps) {
  const { code } = await params;
  return <CheckersRoomClient code={decodeURIComponent(code).toUpperCase()} />;
}
