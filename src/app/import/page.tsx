import type { Metadata } from "next";
import { FileInput } from "lucide-react";
import { ImportForm } from "@/components/import/ImportForm";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Import PGN" };

export default function ImportPage() {
  return (
    <PageContainer size="default" className="page-enter max-w-3xl">
      <PageHeader
        title="Import PGN"
        badge={
          <Badge variant="outline" className="gap-1.5">
            <FileInput className="size-3" aria-hidden="true" />
            Library
          </Badge>
        }
        description="Upload a PGN file or paste PGN text, validate it, and store every game in your library."
      />

      <div className="mt-6">
        <ImportForm />
      </div>

      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        Games are stored server-side in MongoDB and tied to this browser until accounts
        ship in Phase 5 — clearing site data removes that link. Duplicates are detected
        by content hash, so importing the same file twice never creates a second copy.
      </p>
    </PageContainer>
  );
}
