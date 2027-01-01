/**
 * DoodleRush pure unit tests (D29): word bank, guess matching, custom word
 * validation, hint scheduling/patterns, scoring, drawing history and the Zod
 * payload schemas. No sockets or timers here — those live in
 * `doodlerush-socket.test.ts`.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  buildHintIndices,
  builtInWordCount,
  builtInWords,
  hintsDue,
  isCorrectGuess,
  maskedPattern,
  normalizeWordKey,
  parseCustomWordsText,
  pickWordChoices,
  revealedPattern,
  shuffle,
  validateCustomWords,
  wordPool,
  wordCategoryLabel,
} from "@/lib/doodlerush/words";
import {
  drawerPointsForCorrectGuesses,
  formatScore,
  guessPoints,
} from "@/lib/doodlerush/scoring";
import {
  DoodleDrawing,
  DoodleDrawingError,
} from "@/lib/doodlerush/drawing";
import {
  doodleChatSchema,
  doodleCloseSchema,
  doodleCreateSchema,
  doodleDrawBeginSchema,
  doodleDrawEndSchema,
  doodleDrawPointsSchema,
  doodleFillSchema,
  doodleGuessSchema,
  doodleJoinSchema,
  doodleReportSchema,
  doodleSettingsPatchSchema,
  doodleWordSelectSchema,
  doodleNameSchema,
  doodleRoomNameSchema,
} from "@/lib/doodlerush/validation";
import {
  DOODLE_CATEGORY_LABELS,
  DOODLE_CATEGORY_OPTIONS,
  DOODLE_DEFAULT_SETTINGS,
  DOODLE_DIFFICULTY_OPTIONS,
  DOODLE_DRAWER_POINTS_PER_GUESSER,
  DOODLE_HINT_OPTIONS,
  DOODLE_MAX_BATCH_POINTS,
  DOODLE_MAX_PLAYERS,
  DOODLE_MAX_ROOM_NAME_LENGTH,
  DOODLE_MAX_STROKE_POINTS,
  DOODLE_MIN_PLAYERS,
  DOODLE_ROUND_OPTIONS,
  DOODLE_WORD_CHOICE_OPTIONS,
  type DoodlePoint,
  type DoodleSettings,
} from "@/lib/doodlerush/types";

function expectDrawingError(
  fn: () => unknown,
  code: string,
): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof DoodleDrawingError);
    assert.equal(error.code, code);
    return true;
  });
}

describe("DoodleRush constants", () => {
  test("player limits and option ranges match the rules", () => {
    assert.equal(DOODLE_MIN_PLAYERS, 2);
    assert.equal(DOODLE_MAX_PLAYERS, 10);
    assert.deepEqual([...DOODLE_ROUND_OPTIONS], [1, 2, 3, 4, 5]);
    assert.deepEqual([...DOODLE_WORD_CHOICE_OPTIONS], [2, 3, 4]);
    assert.deepEqual([...DOODLE_HINT_OPTIONS], [0, 1, 2, 3]);
    assert.deepEqual([...DOODLE_DIFFICULTY_OPTIONS], [
      "easy",
      "medium",
      "hard",
      "mixed",
    ]);
    assert.equal(DOODLE_DEFAULT_SETTINGS.rounds, 3);
    assert.equal(DOODLE_DEFAULT_SETTINGS.drawSeconds, 80);
    assert.equal(DOODLE_DEFAULT_SETTINGS.wordChoices, 3);
    assert.equal(DOODLE_CATEGORY_OPTIONS.length, 11);
    assert.equal(DOODLE_MAX_BATCH_POINTS, 64);
    assert.equal(DOODLE_MAX_STROKE_POINTS, 4000);
  });

  test("category labels exist for every category", () => {
    for (const category of DOODLE_CATEGORY_OPTIONS) {
      assert.ok(DOODLE_CATEGORY_LABELS[category].length > 0);
    }
    assert.equal(wordCategoryLabel("custom"), "Custom");
    assert.equal(wordCategoryLabel(null), "");
  });
});

describe("DoodleRush word bank", () => {
  test("every category and difficulty has built-in words with unique keys", () => {
    const entries = builtInWords();
    assert.ok(builtInWordCount() >= 300);
    const keys = new Set<string>();
    for (const entry of entries) {
      assert.equal(entry.custom, false);
      assert.ok(entry.word.length >= 2, `word too short: ${entry.word}`);
      assert.equal(entry.key, normalizeWordKey(entry.word));
      assert.ok(!keys.has(entry.key), `duplicate built-in key: ${entry.key}`);
      keys.add(entry.key);
      for (const alias of entry.aliases) {
        assert.ok(normalizeWordKey(alias).length > 0);
        assert.notEqual(normalizeWordKey(alias), entry.key);
      }
    }
    for (const category of DOODLE_CATEGORY_OPTIONS) {
      if (category === "mixed") continue;
      for (const difficulty of ["easy", "medium", "hard"] as const) {
        const pool = wordPool({ category, difficulty, customWords: [] });
        assert.ok(
          pool.length >= 12,
          `${category}/${difficulty} has only ${pool.length} words`,
        );
      }
    }
  });

  test("wordPool filters by category/difficulty and includes custom words first", () => {
    const settings: Pick<DoodleSettings, "category" | "difficulty" | "customWords"> = {
      category: "animals",
      difficulty: "easy",
      customWords: ["  Sunny Day ", "sunny-day", "cat", "Zebra Crossing"],
    };
    const pool = wordPool(settings);
    const custom = pool.filter((entry) => entry.custom);
    assert.deepEqual(
      custom.map((entry) => entry.word),
      ["Sunny Day", "cat", "Zebra Crossing"],
    );
    assert.equal(custom[0].category, "custom");
    for (const entry of pool.filter((item) => !item.custom)) {
      assert.equal(entry.category, "animals");
      assert.equal(entry.difficulty, "easy");
    }
    // "cat" was already picked as a custom word, so the built-in "cat" is
    // suppressed by key dedupe.
    assert.equal(pool.filter((entry) => entry.key === "cat").length, 1);
    assert.equal(pool.find((entry) => entry.key === "cat")?.custom, true);
  });

  test("an impossible filter still falls back to the full bank", () => {
    const pool = wordPool({
      category: "animals",
      difficulty: "easy",
      customWords: ["only-custom"],
    });
    assert.ok(pool.length > 1);
    assert.equal(pool[0].word, "only-custom");
  });

  test("pickWordChoices prefers least-used words and never repeats within one draw", () => {
    const settings = {
      category: "animals",
      difficulty: "easy",
      customWords: [] as string[],
    } satisfies Pick<DoodleSettings, "category" | "difficulty" | "customWords">;
    const usage = new Map<string, number>();
    const first = pickWordChoices(settings, 3, usage, () => 0.3);
    assert.equal(first.choices.length, 3);
    assert.equal(new Set(first.choices.map((entry) => entry.key)).size, 3);
    for (const entry of first.choices) {
      assert.equal(first.usage.get(entry.key), 1);
    }
    const second = pickWordChoices(settings, 3, first.usage, () => 0.7);
    assert.equal(second.choices.length, 3);
    for (const entry of second.choices) {
      const previous = first.choices.find((item) => item.key === entry.key);
      if (previous) {
        // Any repeat is still charged as usage so the pool rotates fairly.
        assert.equal(second.usage.get(entry.key), 2);
      } else {
        assert.equal(second.usage.get(entry.key), 1);
      }
    }
  });

  test("pickWordChoices caps at the pool size without duplicates", () => {
    const settings = {
      category: "animals",
      difficulty: "easy",
      customWords: ["alpha", "beta"],
    } satisfies Pick<DoodleSettings, "category" | "difficulty" | "customWords">;
    const pool = wordPool(settings);
    const picked = pickWordChoices(settings, 100, new Map(), () => 0.5);
    assert.equal(picked.choices.length, Math.min(100, pool.length));
    assert.equal(
      new Set(picked.choices.map((entry) => entry.key)).size,
      picked.choices.length,
    );
  });
});

describe("DoodleRush guess matching", () => {
  test("normalization folds case, accents, punctuation and whitespace", () => {
    assert.equal(normalizeWordKey("  Hot-Air   Balloon! "), "hotairballoon");
    assert.equal(normalizeWordKey("Café"), "cafe");
    assert.equal(normalizeWordKey("T-shirt"), "tshirt");
    assert.equal(normalizeWordKey("!!!"), "");
  });

  test("exact guesses and aliases match, partial guesses never do", () => {
    assert.equal(isCorrectGuess("Cat", "cat"), true);
    assert.equal(isCorrectGuess("  C.A.T! ", "cat"), true);
    assert.equal(isCorrectGuess("ca", "cat"), false);
    assert.equal(isCorrectGuess("cats", "cat"), false);
    assert.equal(isCorrectGuess("scatter", "cat"), false);
    assert.equal(isCorrectGuess("", "cat"), false);
    assert.equal(isCorrectGuess("soccer", "football", ["soccer"]), true);
    assert.equal(isCorrectGuess("football", "football", ["soccer"]), true);
    assert.equal(isCorrectGuess("foot", "football", ["soccer"]), false);
    assert.equal(isCorrectGuess("chamaeleon", "chameleon", ["chamaeleon"]), true);
    assert.equal(isCorrectGuess("cafe", "café"), true);
  });
});

describe("DoodleRush custom words", () => {
  test("validates, trims, dedupes and splits newlines/commas", () => {
    const result = validateCustomWords([
      "  Rocket Ship ",
      "rocket-ship",
      "Pineapple\nPizza, T-shirt",
      "pizza",
    ]);
    assert.equal(result.error, null);
    assert.deepEqual(result.words, [
      "Rocket Ship",
      "Pineapple",
      "Pizza",
      "T-shirt",
    ]);
    assert.deepEqual(parseCustomWordsText("a, b\nc"), ["a", "b", "c"]);
  });

  test("rejects empty shapes, control characters, junk and short words", () => {
    assert.equal(validateCustomWords(undefined).error, null);
    assert.equal(validateCustomWords(null).error, null);
    assert.equal(validateCustomWords("cat").error, "Custom words must be a list of words.");
    assert.equal(validateCustomWords([1]).error, "Custom words must be a list of words.");
    assert.match(validateCustomWords(["ok", "a"]).error ?? "", /at least two letters/);
    assert.match(validateCustomWords(["ok", "😀😀"]).error ?? "", /not a valid custom word/);
    assert.match(validateCustomWords(["ok", "a\u0007b"]).error ?? "", /control characters/);
    assert.match(validateCustomWords(["x".repeat(33)]).error ?? "", /32 characters/);
    const tooMany = Array.from({ length: 101 }, (_, i) => `word${i}`);
    assert.match(validateCustomWords(tooMany).error ?? "", /limited to 100/);
  });

  test("ignores blank separators", () => {
    const result = validateCustomWords(["", "  ", ",\n", "Sun", "sun"]);
    assert.equal(result.error, null);
    assert.deepEqual(result.words, ["Sun"]);
  });
});

describe("DoodleRush hints and patterns", () => {
  test("hintsDue follows the configured fractions and caps at hint count", () => {
    assert.equal(hintsDue(0, 50_000, 100_000), 0);
    assert.equal(hintsDue(2, 0, 100_000), 0);
    assert.equal(hintsDue(1, 49_999, 100_000), 0);
    assert.equal(hintsDue(1, 50_000, 100_000), 1);
    assert.equal(hintsDue(2, 34_999, 100_000), 0);
    assert.equal(hintsDue(2, 35_000, 100_000), 1);
    assert.equal(hintsDue(2, 65_000, 100_000), 2);
    assert.equal(hintsDue(3, 25_000, 100_000), 1);
    assert.equal(hintsDue(3, 50_000, 100_000), 2);
    assert.equal(hintsDue(3, 75_000, 100_000), 3);
    assert.equal(hintsDue(3, 150_000, 100_000), 3);
    assert.equal(hintsDue(3, -5_000, 100_000), 0);
  });

  test("hint count is capped below the full letter count and reveals distinct letters first", () => {
    // "banana" has 3 distinct letters (b, a, n) and 6 letters; the 60% cap
    // allows 3 hints and distinct letters are all offered before duplicates.
    const hints = buildHintIndices("banana", 3, () => 0.1);
    assert.equal(hints.length, 3);
    assert.equal(new Set(hints.map((index) => "banana"[index])).size, 3);
    // A single-letter word or zero hint count can never reveal anything.
    assert.deepEqual(buildHintIndices("a", 3, () => 0.5), []);
    assert.deepEqual(buildHintIndices("banana", 0, () => 0.5), []);
    // A 2-letter word always keeps one letter hidden.
    const twoLetter = buildHintIndices("ox", 3, () => 0.5);
    assert.equal(twoLetter.length, 1);
    // Repeated-letter word: never returns more than idx(letters) - 1.
    const eleven = buildHintIndices("eleveneleven", 3, () => 0.5);
    assert.equal(eleven.length, 3);
    assert.ok(eleven.length < 12);
    // No hint ever points to a space or punctuation.
    for (const index of buildHintIndices("hot air balloon", 3, () => 0.5)) {
      assert.match("hot air balloon"[index], /\p{L}/u);
    }
  });

  test("maskedPattern hides unrevealed letters and keeps spaces/punctuation", () => {
    const pattern = maskedPattern("hot air", [0, 4], 1);
    assert.deepEqual(pattern, ["h", null, null, " ", null, null, null]);
    assert.deepEqual(maskedPattern("hot air", [0, 4], 0), [
      null,
      null,
      null,
      " ",
      null,
      null,
      null,
    ]);
    assert.deepEqual(maskedPattern("hot air", [0, 4], 2), [
      "h",
      null,
      null,
      " ",
      "a",
      null,
      null,
    ]);
    // A hint index outside the word is ignored rather than leaking.
    assert.deepEqual(maskedPattern("cat", [99], 1), [null, null, null]);
    assert.deepEqual(revealedPattern("hot air"), [
      "h",
      "o",
      "t",
      " ",
      "a",
      "i",
      "r",
    ]);
  });
});

describe("DoodleRush scoring", () => {
  test("guess points scale linearly with remaining time, clamped to 50..1000", () => {
    assert.equal(guessPoints(80_000, 80_000), 1000);
    assert.equal(guessPoints(40_000, 80_000), 500);
    assert.equal(guessPoints(0, 80_000), 50);
    assert.equal(guessPoints(1_000, 80_000), 50); // 12.5 -> floor 50
    assert.equal(guessPoints(4_000, 80_000), 50); // 50 exactly
    assert.equal(guessPoints(80_000, 80_000), 1000);
    assert.equal(guessPoints(160_000, 80_000), 1000);
    assert.equal(guessPoints(-100, 80_000), 50);
    assert.equal(guessPoints(60_000, 0), 50);
    assert.equal(guessPoints(Number.NaN, 80_000), 50);
    assert.equal(guessPoints(80_000, Number.NaN), 50);
    assert.equal(guessPoints(37_700, 60_000), 628);
    assert.equal(guessPoints(30_000, 60_000), 500);
  });

  test("drawer earns 100 per correct guesser", () => {
    assert.equal(DOODLE_DRAWER_POINTS_PER_GUESSER, 100);
    assert.equal(drawerPointsForCorrectGuesses(0), 0);
    assert.equal(drawerPointsForCorrectGuesses(3), 300);
    assert.equal(drawerPointsForCorrectGuesses(-2), 0);
    assert.equal(drawerPointsForCorrectGuesses(2.9), 200);
    assert.equal(formatScore(1234), "1,234");
  });
});

describe("DoodleRush drawing history", () => {
  const point = (x: number, y: number): DoodlePoint => [x, y];

  function drawStroke(
    drawing: DoodleDrawing,
    playerId: string,
    id: string,
    points: DoodlePoint[] = [point(0.1, 0.1)],
  ): void {
    const [first, ...rest] = points;
    const seq = drawing.beginStroke(playerId, {
      strokeId: id,
      tool: "brush",
      color: "#112233",
      size: 8,
      point: first,
    }).seq;
    assert.ok(seq > 0);
    let batch = 1;
    for (let i = 0; i < rest.length; i += 50) {
      const chunk = rest.slice(i, i + 50);
      drawing.addPoints(playerId, id, batch, chunk);
      batch += 1;
    }
    drawing.endStroke(playerId, id, batch);
  }

  test("commits strokes in sequence with normalized points", () => {
    const drawing = new DoodleDrawing();
    drawing.reset(1);
    const seq1 = drawing.beginStroke("p1", {
      strokeId: "stroke-one",
      tool: "brush",
      color: "#ff0000",
      size: 12,
      point: [0.25, 0.5],
    }).seq;
    assert.equal(seq1, 1);
    drawing.addPoints("p1", "stroke-one", 1, [point(0.5, 0.5)]);
    const ended = drawing.endStroke("p1", "stroke-one", 2);
    assert.ok(ended.revision > 0);
    assert.equal(drawing.hasActiveStroke, false);
    const snap = drawing.snapshot();
    assert.equal(snap.ops.length, 1);
    const op = snap.ops[0];
    assert.equal(op.kind, "stroke");
    if (op.kind !== "stroke") return;
    assert.equal(op.id, "stroke-one");
    assert.equal(op.playerId, "p1");
    assert.equal(op.color, "#ff0000");
    assert.equal(op.size, 12);
    assert.deepEqual(op.points, [
      [0.25, 0.5],
      [0.5, 0.5],
    ]);
    // Undo still has the empty-canvas snapshot to step back to.
    assert.equal(drawing.canUndo, true);
    assert.equal(drawing.canRedo, false);
  });

  test("rejects malformed stroke lifecycles", () => {
    const drawing = new DoodleDrawing();
    drawing.reset(1);
    drawing.beginStroke("p1", {
      strokeId: "stroke-one",
      tool: "eraser",
      color: "#000000",
      size: 4,
      point: [0.2, 0.2],
    });
    expectDrawingError(
      () =>
        drawing.beginStroke("p1", {
          strokeId: "stroke-two",
          tool: "brush",
          color: "#000000",
          size: 4,
          point: [0.2, 0.2],
        }),
      "StrokeInProgress",
    );
    expectDrawingError(
      () => drawing.addPoints("p2", "stroke-one", 1, [[0.3, 0.3]]),
      "NotYourStroke",
    );
    expectDrawingError(
      () => drawing.addPoints("p1", "stroke-one", 2, [[0.3, 0.3]]),
      "OutOfSequence",
    );
    expectDrawingError(
      () => drawing.addPoints("p1", "missing-stroke", 1, [[0.3, 0.3]]),
      "UnknownStroke",
    );
    expectDrawingError(
      () => drawing.undo(),
      "StrokeInProgress",
    );
    expectDrawingError(
      () => drawing.fill("p1", "#ffffff"),
      "StrokeInProgress",
    );
    drawing.addPoints("p1", "stroke-one", 1, [[0.3, 0.3]]);
    expectDrawingError(
      () => drawing.endStroke("p1", "stroke-one", 3),
      "OutOfSequence",
    );
    drawing.endStroke("p1", "stroke-one", 2);
    expectDrawingError(
      () =>
        drawing.beginStroke("p1", {
          strokeId: "stroke-one",
          tool: "brush",
          color: "#000000",
          size: 4,
          point: [0.2, 0.2],
        }),
      "DuplicateStroke",
    );
    expectDrawingError(
      () => drawing.addPoints("p1", "stroke-one", 2, [[0.5, 0.5]]),
      "UnknownStroke",
    );
  });

  test("enforces the per-batch and per-stroke point limits", () => {
    const drawing = new DoodleDrawing();
    drawing.reset(1);
    drawing.beginStroke("p1", {
      strokeId: "stroke-long",
      tool: "brush",
      color: "#111111",
      size: 4,
      point: [0, 0],
    });
    const tooMany = Array.from({ length: DOODLE_MAX_BATCH_POINTS + 1 }, () =>
      point(0.5, 0.5),
    );
    expectDrawingError(
      () => drawing.addPoints("p1", "stroke-long", 1, tooMany),
      "TooManyPoints",
    );
    let batch = 1;
    let added = 0;
    while (added + DOODLE_MAX_BATCH_POINTS <= DOODLE_MAX_STROKE_POINTS - 1) {
      const chunk = Array.from({ length: DOODLE_MAX_BATCH_POINTS }, () =>
        point(0.5, 0.5),
      );
      drawing.addPoints("p1", "stroke-long", batch, chunk);
      batch += 1;
      added += chunk.length;
    }
    assert.ok(added < DOODLE_MAX_STROKE_POINTS - 1);
    // Top up to exactly the cap (1 start point + `added` + remainder).
    const remainder = DOODLE_MAX_STROKE_POINTS - 1 - added;
    drawing.addPoints(
      "p1",
      "stroke-long",
      batch,
      Array.from({ length: remainder }, () => point(0.5, 0.5)),
    );
    // One more point would exceed the stroke cap.
    expectDrawingError(
      () => drawing.addPoints("p1", "stroke-long", batch + 1, [point(0.1, 0.1)]),
      "StrokeTooLong",
    );
  });

  test("undo, redo and clear walk history without losing future ops", () => {
    const drawing = new DoodleDrawing();
    drawing.reset(1);
    assert.equal(drawing.undo(), false);
    assert.equal(drawing.redo(), false);
    assert.equal(drawing.clear(), false);
    drawStroke(drawing, "p1", "stroke-one");
    drawStroke(drawing, "p1", "stroke-two");
    assert.equal(drawing.ops().length, 2);
    assert.equal(drawing.undo(), true);
    assert.equal(drawing.ops().length, 1);
    assert.equal(drawing.canUndo, true);
    assert.equal(drawing.canRedo, true);
    assert.equal(drawing.undo(), true);
    assert.equal(drawing.ops().length, 0);
    assert.equal(drawing.undo(), false);
    assert.equal(drawing.redo(), true);
    assert.equal(drawing.ops().length, 1);
    // A new operation after undo drops the redo branch.
    drawing.fill("p1", "#abcdef");
    assert.equal(drawing.canRedo, false);
    assert.equal(drawing.ops().length, 2);
    const fillOp = drawing.ops()[1];
    assert.equal(fillOp.kind, "fill");
    if (fillOp.kind === "fill") {
      assert.equal(fillOp.color, "#abcdef");
      assert.equal(fillOp.id, "fill-3");
    }
    assert.equal(drawing.redo(), false);
    assert.equal(drawing.clear(), true);
    assert.equal(drawing.ops().length, 0);
    assert.equal(drawing.canUndo, true);
    assert.equal(drawing.undo(), true);
    assert.equal(drawing.ops().length, 2);
    assert.equal(drawing.redo(), true);
    assert.equal(drawing.ops().length, 0);
  });

  test("finalizeActive commits an in-progress stroke and reset clears state", () => {
    const drawing = new DoodleDrawing();
    drawing.reset(2);
    assert.equal(drawing.finalizeActive(), false);
    drawing.beginStroke("p1", {
      strokeId: "stroke-active",
      tool: "brush",
      color: "#222222",
      size: 6,
      point: [0.1, 0.2],
    });
    drawing.addPoints("p1", "stroke-active", 1, [point(0.3, 0.4)]);
    const live = drawing.snapshot();
    assert.ok(live.activeStroke);
    assert.equal(live.activeStroke?.id, "stroke-active");
    assert.equal(live.activeStroke?.points.length, 2);
    assert.equal(live.ops.length, 0);
    assert.equal(drawing.finalizeActive(), true);
    assert.equal(drawing.snapshot().activeStroke, null);
    assert.equal(drawing.ops().length, 1);
    const revisionBeforeReset = drawing.revision;
    drawing.reset(3);
    assert.equal(drawing.turnNumber, 3);
    assert.equal(drawing.ops().length, 0);
    assert.equal(drawing.canUndo, false);
    assert.equal(drawing.canRedo, false);
    assert.equal(drawing.revision, revisionBeforeReset + 1);
    // Stroke ids reset with the turn so clients may reuse their prefix.
    drawStroke(drawing, "p1", "stroke-one");
    assert.equal(drawing.ops().length, 1);
  });

  test("a stroke id cannot be reused after an undo removes it", () => {
    const drawing = new DoodleDrawing();
    drawing.reset(1);
    drawStroke(drawing, "p1", "stroke-one");
    drawing.undo();
    expectDrawingError(
      () =>
        drawing.beginStroke("p1", {
          strokeId: "stroke-one",
          tool: "brush",
          color: "#111111",
          size: 4,
          point: [0, 0],
        }),
      "DuplicateStroke",
    );
  });
});

describe("DoodleRush shuffle", () => {
  test("is deterministic with a constant RNG and preserves elements", () => {
    assert.deepEqual(shuffle([1, 2, 3, 4], () => 0.5), [1, 4, 2, 3]);
    assert.deepEqual(shuffle([1, 2, 3, 4], () => 0), [2, 3, 4, 1]);
    const items = ["a", "b", "c", "d", "e"];
    const out = shuffle(items, () => 0.42);
    assert.deepEqual([...out].sort(), [...items].sort());
    assert.notEqual(out, items);
  });
});

describe("DoodleRush validation schemas", () => {
  test("names and room names trim, cap length and reject control characters", () => {
    assert.equal(doodleNameSchema.parse("  Ravi  "), "Ravi");
    assert.equal(doodleNameSchema.safeParse("   ").success, false);
    assert.equal(doodleNameSchema.safeParse("x".repeat(21)).success, false);
    assert.equal(doodleNameSchema.safeParse("bad\u0007name").success, false);
    assert.equal(
      doodleRoomNameSchema.safeParse("x".repeat(DOODLE_MAX_ROOM_NAME_LENGTH + 1))
        .success,
      false,
    );
    assert.equal(doodleRoomNameSchema.parse("  Friday Night  "), "Friday Night");
  });

  test("settings patch accepts only the published option values", () => {
    assert.equal(doodleSettingsPatchSchema.safeParse({}).success, true);
    const ok = doodleSettingsPatchSchema.parse({
      rounds: 5,
      drawSeconds: 120,
      wordChoices: 4,
      hints: 3,
      difficulty: "hard",
      category: "entertainment",
      customWords: ["  Blue Whale ", "blue-whale", "Rocket"],
    });
    assert.deepEqual(ok.customWords, ["Blue Whale", "Rocket"]);
    for (const bad of [
      { rounds: 0 },
      { rounds: 6 },
      { drawSeconds: 31 },
      { wordChoices: 5 },
      { hints: 4 },
      { difficulty: "insane" },
      { category: "space" },
      { customWords: ["a"] },
    ]) {
      assert.equal(
        doodleSettingsPatchSchema.safeParse(bad).success,
        false,
        `expected rejection for ${JSON.stringify(bad)}`,
      );
    }
  });

  test("create/join payloads require secure invite or seat tokens of a sane size", () => {
    const create = doodleCreateSchema.parse({
      name: "Ravi",
      avatar: "rocket",
      roomName: "Friday",
      settings: { rounds: 2, hints: 1 },
    });
    assert.equal(create.settings?.rounds, 2);
    assert.equal(
      doodleCreateSchema.safeParse({
        name: "Ravi",
        avatar: "not-an-avatar",
        roomName: "Friday",
      }).success,
      false,
    );
    const join = doodleJoinSchema.parse({
      code: "abc234",
      name: "Mina",
      avatar: "splash",
      inviteToken: "a".repeat(48),
    });
    assert.equal(join.code, "ABC234");
    assert.equal(
      doodleJoinSchema.safeParse({ code: "ABC23" }).success,
      false,
    );
    assert.equal(
      doodleJoinSchema.safeParse({ code: "ABC234", inviteToken: "short" }).success,
      false,
    );
    assert.equal(
      doodleJoinSchema.safeParse({ code: "ABC234", seatToken: "x".repeat(129) })
        .success,
      false,
    );
  });

  test("word-select, guess, chat and report payloads enforce limits", () => {
    assert.equal(doodleWordSelectSchema.parse({ word: " Rocket " }).word, "Rocket");
    assert.equal(doodleWordSelectSchema.safeParse({ word: "   " }).success, false);
    assert.equal(doodleGuessSchema.parse({ text: " cat " }).text, "cat");
    assert.equal(doodleGuessSchema.safeParse({ text: "" }).success, false);
    assert.equal(
      doodleGuessSchema.safeParse({ text: "x".repeat(121) }).success,
      false,
    );
    assert.equal(
      doodleGuessSchema.safeParse({ text: "bad\nline" }).success,
      false,
    );
    assert.equal(doodleChatSchema.parse({ text: " hi " }).text, "hi");
    assert.equal(
      doodleChatSchema.safeParse({ text: "x".repeat(281) }).success,
      false,
    );
    assert.equal(
      doodleReportSchema.safeParse({ messageId: "m-1", reason: "spam" }).success,
      true,
    );
    assert.equal(
      doodleReportSchema.safeParse({ messageId: "", reason: "spam" }).success,
      false,
    );
    assert.equal(
      doodleReportSchema.safeParse({ messageId: "m-1", reason: "x".repeat(121) })
        .success,
      false,
    );
    assert.equal(doodleCloseSchema.safeParse(undefined).success, true);
    assert.equal(
      doodleCloseSchema.safeParse({ reason: "x".repeat(121) }).success,
      false,
    );
  });

  test("drawing payloads bound coordinates, colours, brush size and batch shapes", () => {
    const begin = doodleDrawBeginSchema.parse({
      strokeId: "stroke-12345678",
      tool: "brush",
      color: "#AABBCC",
      size: 10,
      point: [0.5, 0.25],
    });
    assert.equal(begin.color, "#aabbcc");
    for (const bad of [
      { ...begin, tool: "spray" },
      { ...begin, color: "red" },
      { ...begin, color: "#abc" },
      { ...begin, size: 1 },
      { ...begin, size: 73 },
      { ...begin, point: [1.01, 0] },
      { ...begin, point: [-0.01, 0] },
      { ...begin, strokeId: "short" },
      { ...begin, strokeId: "bad stroke id!" },
    ]) {
      assert.equal(
        doodleDrawBeginSchema.safeParse(bad).success,
        false,
        `expected rejection for ${JSON.stringify(bad)}`,
      );
    }
    assert.equal(
      doodleDrawPointsSchema.safeParse({
        strokeId: "stroke-12345678",
        batchSeq: 1,
        points: [[0, 0], [1, 1]],
      }).success,
      true,
    );
    assert.equal(
      doodleDrawPointsSchema.safeParse({
        strokeId: "stroke-12345678",
        batchSeq: 0,
        points: [[0, 0]],
      }).success,
      false,
    );
    assert.equal(
      doodleDrawPointsSchema.safeParse({
        strokeId: "stroke-12345678",
        batchSeq: 1,
        points: [],
      }).success,
      false,
    );
    assert.equal(
      doodleDrawPointsSchema.safeParse({
        strokeId: "stroke-12345678",
        batchSeq: 1,
        points: Array.from({ length: DOODLE_MAX_BATCH_POINTS + 1 }, () => [0, 0]),
      }).success,
      false,
    );
    assert.equal(
      doodleDrawEndSchema.safeParse({ strokeId: "stroke-12345678", batchSeq: 1 })
        .success,
      true,
    );
    assert.equal(
      doodleFillSchema.safeParse({ color: "#00ff00" }).success,
      true,
    );
    assert.equal(doodleFillSchema.safeParse({ color: "green" }).success, false);
  });
});
