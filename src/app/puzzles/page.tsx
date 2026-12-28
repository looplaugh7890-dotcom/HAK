import type { Metadata } from "next";
import { PageContainer } from "@/components/layout/PageContainer";
import { PuzzleTrainer } from "@/components/puzzles/PuzzleTrainer";
import { PUZZLES } from "@/lib/puzzles/data";

export const metadata: Metadata = {
  title: "Puzzles",
  description:
    "Solve engine-checked mate puzzles with easy, medium and hard ratings.",
};

export default function PuzzlesPage() {
  return (
    <PageContainer size="wide" className="page-enter">
      <PuzzleTrainer puzzles={PUZZLES} />
    </PageContainer>
  );
}
