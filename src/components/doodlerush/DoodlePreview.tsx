"use client";

import { cn } from "@/lib/utils";

/**
 * Decorative DoodleRush illustration: a paper canvas mid-doodle with a
 * colour palette strip and a few avatar chips. Purely visual — the live
 * canvas is always driven by the server's stroke protocol.
 */
export function DoodlePreview({ className }: { className?: string }) {
  return (
    <div className={cn("doodle-preview", className)} aria-hidden="true">
      <div className="doodle-preview-paper">
        <svg
          viewBox="0 0 320 220"
          className="h-full w-full"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {/* sun */}
          <circle cx="256" cy="58" r="24" fill="#fde68a" stroke="#eab308" strokeWidth="4" />
          <path d="M256 22v-8M256 102v-8M292 58h8M212 58h8M281 33l6-6M225 89l6-6M281 83l6 6M225 27l6 6" stroke="#eab308" strokeWidth="4" />
          {/* hills */}
          <path d="M14 190c36-34 74-38 112-10 30-26 70-28 108-4 22-12 50-12 72 2" stroke="#22c55e" strokeWidth="6" />
          {/* house */}
          <path d="M72 152l46-40 46 40" stroke="#ef4444" strokeWidth="6" />
          <rect x="88" y="152" width="60" height="46" rx="3" fill="#fff7ed" stroke="#92400e" strokeWidth="5" />
          <rect x="106" y="168" width="18" height="30" rx="2" fill="#f97316" stroke="#92400e" strokeWidth="4" />
          <rect x="130" y="164" width="12" height="12" rx="2" fill="#93c5fd" stroke="#3b82f6" strokeWidth="3" />
          {/* tree */}
          <path d="M210 198v-40" stroke="#92400e" strokeWidth="7" />
          <path d="M210 100c24 18 28 46 0 62-28-16-24-44 0-62z" fill="#bbf7d0" stroke="#16a34a" strokeWidth="5" />
          {/* squiggle + arrow note */}
          <path d="M28 132c12-12 22 12 34 0s22 12 34 0" stroke="#8b5cf6" strokeWidth="5" />
          <path d="M240 152l24-10-6 24" stroke="#0ea5e9" strokeWidth="5" />
        </svg>
      </div>
      <div className="doodle-preview-toolbar">
        <span className="doodle-preview-swatch" style={{ backgroundColor: "#1f2937" }} />
        <span className="doodle-preview-swatch" style={{ backgroundColor: "#ef4444" }} />
        <span className="doodle-preview-swatch" style={{ backgroundColor: "#f59e0b" }} />
        <span className="doodle-preview-swatch" style={{ backgroundColor: "#22c55e" }} />
        <span className="doodle-preview-swatch" style={{ backgroundColor: "#3b82f6" }} />
        <span className="doodle-preview-swatch" style={{ backgroundColor: "#8b5cf6" }} />
        <span className="doodle-preview-stroke" />
      </div>
      <div className="doodle-preview-chips">
        <span className="doodle-preview-chip" data-doodle-avatar="bloom" />
        <span className="doodle-preview-chip" data-doodle-avatar="bolt" />
        <span className="doodle-preview-chip" data-doodle-avatar="rocket" />
        <span className="doodle-preview-badge">2–10 players</span>
      </div>
    </div>
  );
}

export default DoodlePreview;
