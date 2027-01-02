import type { Metadata } from "next";
import { SnakeRoomClient } from "@/components/snake/SnakeRoomClient";

interface SnakeRoomPageProps {
  params: Promise<{ code: string }>;
}

export async function generateMetadata({
  params,
}: SnakeRoomPageProps): Promise<Metadata> {
  const { code } = await params;
  return {
    title: `Snakes & Ladders · Room ${decodeURIComponent(code).toUpperCase()}`,
    description: "Live Snakes & Ladders room with seats, text chat and voice chat.",
  };
}

export default async function SnakeRoomPage({ params }: SnakeRoomPageProps) {
  const { code } = await params;
  return <SnakeRoomClient code={decodeURIComponent(code).toUpperCase()} />;
}
