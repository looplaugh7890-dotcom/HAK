"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface DeleteGameButtonProps {
  gameId: string;
  /** Shown in the confirmation so the user knows exactly what disappears. */
  label: string;
}

/**
 * Deletes one stored game after an explicit confirmation.
 *
 * On success the route cache is refreshed so the list re-renders from the
 * database — the row is never merely hidden in client state.
 */
export function DeleteGameButton({ gameId, label }: DeleteGameButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirmDelete = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/games/${gameId}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        toast.error("Could not delete the game", {
          description: body?.error ?? `HTTP ${response.status}`,
        });
        return;
      }
      setOpen(false);
      toast.success("Game deleted");
      router.refresh();
    } catch {
      toast.error("Could not delete the game", {
        description: "The server could not be reached.",
      });
    } finally {
      setBusy(false);
    }
  }, [gameId, router]);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Delete ${label}`}
        onClick={() => setOpen(true)}
        className="size-8 text-muted-foreground hover:text-destructive"
      >
        <Trash2 className="size-4" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this game?</DialogTitle>
            <DialogDescription>
              {label} will be removed from your library permanently. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Keep game
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDelete} disabled={busy}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
