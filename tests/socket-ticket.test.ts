/**
 * Unit tests for signed socket tickets (D16).
 *
 * Tickets are encrypted with AUTH_SECRET under a socket-only salt, scoped to
 * one room, and prove identity only — the socket server still authorizes the
 * room. Run: npm test
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  issueSocketTicket,
  SOCKET_TICKET_TTL_SECONDS,
  verifySocketTicket,
} from "@/lib/multiplayer/socketTicket";

const SECRET = "test-secret-with-plenty-of-entropy-0123456789";
const OTHER_SECRET = "another-test-secret-with-plenty-of-entropy-987654";
const ROOM_A = "11111111-1111-4111-8111-111111111111";
const ROOM_B = "22222222-2222-4222-8222-222222222222";

describe("socket tickets", () => {
  test("a ticket round-trips the user id and display name for its room", async () => {
    const token = await issueSocketTicket({
      secret: SECRET,
      userId: "user-123",
      userName: "Ada",
      roomId: ROOM_A,
    });

    const identity = await verifySocketTicket({
      token,
      secret: SECRET,
      roomId: ROOM_A,
    });

    assert.deepEqual(identity, { userId: "user-123", userName: "Ada" });
    assert.equal(SOCKET_TICKET_TTL_SECONDS, 300);
  });

  test("an anonymous owner id round-trips with a null display name", async () => {
    const ownerId = "33333333-3333-4333-8333-333333333333";
    const token = await issueSocketTicket({
      secret: SECRET,
      userId: ownerId,
      userName: null,
      roomId: ROOM_A,
    });

    const identity = await verifySocketTicket({
      token,
      secret: SECRET,
      roomId: ROOM_A,
    });

    assert.deepEqual(identity, { userId: ownerId, userName: null });
  });

  test("a ticket is bound to one room", async () => {
    const token = await issueSocketTicket({
      secret: SECRET,
      userId: "user-123",
      userName: "Ada",
      roomId: ROOM_A,
    });

    assert.equal(
      await verifySocketTicket({ token, secret: SECRET, roomId: ROOM_B }),
      null,
    );
  });

  test("a ticket fails with a different secret", async () => {
    const token = await issueSocketTicket({
      secret: SECRET,
      userId: "user-123",
      userName: "Ada",
      roomId: ROOM_A,
    });

    assert.equal(
      await verifySocketTicket({ token, secret: OTHER_SECRET, roomId: ROOM_A }),
      null,
    );
  });

  test("tampered, empty and missing tickets are refused", async () => {
    const token = await issueSocketTicket({
      secret: SECRET,
      userId: "user-123",
      userName: "Ada",
      roomId: ROOM_A,
    });
    const tampered = `${token.slice(0, -2)}${token.endsWith("aa") ? "bb" : "aa"}`;

    assert.equal(
      await verifySocketTicket({ token: tampered, secret: SECRET, roomId: ROOM_A }),
      null,
    );
    assert.equal(
      await verifySocketTicket({ token: "", secret: SECRET, roomId: ROOM_A }),
      null,
    );
    assert.equal(
      await verifySocketTicket({ token: null, secret: SECRET, roomId: ROOM_A }),
      null,
    );
  });
});
