import type { Metadata } from "next";
import { ImportForm } from "@/components/import/ImportForm";

export const metadata: Metadata = { title: "Import PGN" };

export default function ImportPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight">Import PGN</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload a PGN file or paste PGN text, validate it, and store every game in your
          library.
        </p>
      </header>

      <ImportForm />

      <p className="mt-4 text-xs text-muted-foreground">
        Games are stored server-side in MongoDB and tied to this browser until accounts
        ship in Phase 5 — clearing site data removes that link. Duplicates are detected
        by content hash, so importing the same file twice never creates a second copy.
      </p>
    </div>
  );
}
