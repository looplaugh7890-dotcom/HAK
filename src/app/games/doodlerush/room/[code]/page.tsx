import type { Metadata } from "next";
import { DoodleRoomClient } from "@/components/doodlerush/DoodleRoomClient";
import { DOODLE_INVITE_TOKEN_PATTERN } from "@/lib/doodlerush/types";

interface DoodleRoomPageProps {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ invite?: string | string[] }>;
}

export async function generateMetadata({
  params,
}: DoodleRoomPageProps): Promise<Metadata> {
  const { code } = await params;
  const normalized = decodeURIComponent(code).toUpperCase().slice(0, 12);
  return {
    title: `DoodleRush — Room ${normalized}`,
    description:
      "A private live DoodleRush drawing and guessing room for 2–10 real players.",
  };
}

export default async function DoodleRoomPage({
  params,
  searchParams,
}: DoodleRoomPageProps) {
  const { code } = await params;
  const query = await searchParams;
  const rawInvite = Array.isArray(query.invite)
    ? query.invite[0]
    : query.invite;
  const initialInviteToken =
    rawInvite && DOODLE_INVITE_TOKEN_PATTERN.test(rawInvite)
      ? rawInvite
      : null;
  const normalizedCode = decodeURIComponent(code).toUpperCase();
  return (
    <DoodleRoomClient
      code={normalizedCode}
      initialInviteToken={initialInviteToken}
    />
  );
}
