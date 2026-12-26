"use client";

import { useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { FileUp, Library, ShieldCheck, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { parsePgn, type PgnParseResult } from "@/lib/chess/pgn";
import { cn } from "@/lib/utils";

interface ImportOutcomeResponse {
  imported: number;
  duplicates: number;
  failed: number;
  errors: Array<{ index: number; message: string }>;
  games: Array<{
    id: string;
    white: string;
    black: string;
    result: string;
    opening?: string;
    totalMoves: number;
  }>;
  error?: string;
  details?: Array<{ path: string; message: string }>;
}

/**
 * PGN import UI.
 *
 * The preview is *live*: the text is parsed with the same `parsePgn` the API
 * uses, on every change, through `useDeferredValue` so typing in the textarea
 * is never blocked by parsing a large file. Nothing is stored until Import is
 * pressed, and the server parses the raw text again — no position data ever
 * travels from here.
 */
export function ImportForm() {
  const [pgn, setPgn] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcomeResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Deferred so a 1 MB file re-paints the textarea first, then the preview.
  const deferredPgn = useDeferredValue(pgn);
  const preview = useMemo<PgnParseResult | null>(
    () => (deferredPgn.trim() ? parsePgn(deferredPgn) : null),
    [deferredPgn],
  );
  const previewStale = deferredPgn !== pgn;

  const handleChange = useCallback((value: string) => {
    setPgn(value);
    setOutcome(null);
  }, []);

  const handleFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      const text = await file.text();
      setFileName(file.name);
      handleChange(text);
    },
    [handleChange],
  );

  const handleImport = useCallback(async () => {
    // Parse the current text rather than trusting a possibly stale preview.
    const result = pgn.trim() ? parsePgn(pgn) : { games: [], errors: [] };
    if (result.games.length === 0) {
      toast.error("Nothing to import", {
        description: result.errors[0]?.message ?? "No games were found in this PGN.",
      });
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pgn }),
      });
      const data = (await response.json()) as ImportOutcomeResponse;

      if (!response.ok) {
        setOutcome(null);
        toast.error("Import failed", { description: data.error ?? `HTTP ${response.status}` });
        return;
      }

      setOutcome(data);
      if (data.imported > 0) {
        toast.success(
          `Imported ${data.imported} game${data.imported === 1 ? "" : "s"}`,
          {
            description:
              data.duplicates > 0
                ? `${data.duplicates} duplicate${data.duplicates === 1 ? " was" : "s were"} skipped.`
                : undefined,
          },
        );
      } else if (data.duplicates > 0) {
        toast.info("Already in your library", {
          description: `${data.duplicates} duplicate${data.duplicates === 1 ? "" : "s"} skipped.`,
        });
      }
    } catch {
      toast.error("Import failed", { description: "The server could not be reached." });
    } finally {
      setBusy(false);
    }
  }, [pgn]);

  const found = preview?.games.length ?? 0;
  const parseErrors = preview?.errors ?? [];
  const canImport = pgn.trim().length > 0 && !busy;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Upload className="size-4 text-primary" aria-hidden="true" />
            Add games to your library
          </CardTitle>
          <CardDescription>
            Paste a PGN or choose a file — the preview below updates as you type,
            computed by chess.js. Every move is validated before anything is
            stored; invalid games are reported and skipped.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Tabs defaultValue="paste">
            <TabsList>
              <TabsTrigger value="paste">Paste PGN</TabsTrigger>
              <TabsTrigger value="file">Upload file</TabsTrigger>
            </TabsList>

            <TabsContent value="paste" className="mt-3">
              <Textarea
                value={pgn}
                onChange={(event) => handleChange(event.target.value)}
                placeholder={
                  '[Event "Casual Game"]\n[Site "?"]\n[Date "????.??.??"]\n[White "Player One"]\n[Black "Player Two"]\n[Result "*"]\n\n1. e4 e5 2. Nf3 Nc6 *'
                }
                aria-label="PGN text"
                className="min-h-64 font-mono text-xs"
                spellCheck={false}
              />
            </TabsContent>

            <TabsContent value="file" className="mt-3">
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border px-4 py-8 text-center">
                <FileUp className="size-6 text-muted-foreground" aria-hidden="true" />
                <div>
                  <p className="text-sm font-medium">Choose a .pgn or .txt file</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Multi-game files are split automatically.
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pgn,.txt,text/plain"
                  aria-label="PGN file"
                  className="hidden"
                  onChange={(event) => handleFile(event.target.files?.[0])}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Select file
                </Button>
                {fileName ? (
                  <p className="font-mono text-xs text-muted-foreground">{fileName}</p>
                ) : null}
              </div>
            </TabsContent>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={handleImport} disabled={!canImport}>
              {busy ? "Importing…" : `Import${found > 0 ? ` ${found} game${found === 1 ? "" : "s"}` : ""}`}
            </Button>
            {preview ? (
              <span className="text-xs text-muted-foreground" role="status">
                {previewStale ? (
                  <>Rechecking…</>
                ) : (
                  <>
                    {found} game{found === 1 ? "" : "s"} valid
                    {parseErrors.length > 0
                      ? ` · ${parseErrors.length} rejected`
                      : ""}
                  </>
                )}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {preview ? <PreviewPanel result={preview} /> : null}
      {outcome ? <OutcomePanel outcome={outcome} /> : null}
    </div>
  );
}

function PreviewPanel({ result }: { result: PgnParseResult }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium">Preview</CardTitle>
        <CardDescription>
          Computed locally from your PGN — this is exactly what will be stored.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {result.games.length === 0 && result.errors.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to import yet.</p>
        ) : null}

        {result.games.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {result.games.map((game) => (
              <li
                key={game.index}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-surface px-3 py-2"
              >
                <span className="font-mono text-xs text-muted-foreground/70">
                  #{game.index + 1}
                </span>
                <span className="text-sm font-medium">
                  {game.whitePlayer} <span className="text-muted-foreground">vs</span>{" "}
                  {game.blackPlayer}
                </span>
                <Badge variant="outline" className="font-mono">
                  {game.result}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {game.totalMoves} move{game.totalMoves === 1 ? "" : "s"}
                </span>
                {game.opening ? (
                  <span className="text-xs text-muted-foreground">
                    {game.eco ? `${game.eco} · ` : ""}
                    {game.opening}
                  </span>
                ) : null}
                {game.date && !game.date.includes("?") ? (
                  <span className="font-mono text-xs text-muted-foreground/70">
                    {game.date}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {result.errors.length > 0 ? (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
            <p className="text-sm font-medium text-destructive">
              {result.errors.length} game{result.errors.length === 1 ? "" : "s"} rejected
            </p>
            <ul className="mt-2 flex flex-col gap-1">
              {result.errors.map((err) => (
                <li key={err.index} className="font-mono text-xs text-destructive/90">
                  #{err.index + 1}: {err.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function OutcomePanel({ outcome }: { outcome: ImportOutcomeResponse }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          Import result
        </CardTitle>
        <CardDescription>
          {outcome.imported} saved · {outcome.duplicates} duplicate
          {outcome.duplicates === 1 ? "" : "s"} skipped · {outcome.failed} rejected
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {outcome.games.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {outcome.games.map((game) => (
              <li
                key={game.id}
                className={cn(
                  "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border px-3 py-1.5 text-sm",
                )}
              >
                <span>
                  {game.white} vs {game.black}
                </span>
                <Badge variant="outline" className="font-mono">
                  {game.result}
                </Badge>
                {game.opening ? (
                  <span className="text-xs text-muted-foreground">{game.opening}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {outcome.errors.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {outcome.errors.map((err) => (
              <li key={err.index} className="font-mono text-xs text-destructive/90">
                #{err.index + 1}: {err.message}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" asChild>
            <Link href="/games">
              <Library className="size-3.5" />
              Open library
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
