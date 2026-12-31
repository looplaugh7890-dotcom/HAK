import type { Metadata } from "next";
import { UnoRoomClient } from "@/components/uno/UnoRoomClient";

interface UnoRoomPageProps {
  params: Promise<{ code: string }>;
}

export async function generateMetadata({
  params,
}: UnoRoomPageProps): Promise<Metadata> {
  const { code } = await params;
  return {
    title: `UNO · Room ${decodeURIComponent(code).toUpperCase()}`,
    description: "Live UNO room with up to 10 seats, text chat and voice chat.",
  };
}

export default async function UnoRoomPage({ params }: UnoRoomPageProps) {
  const { code } = await params;
  return <UnoRoomClient code={decodeURIComponent(code).toUpperCase()} />;
}
