import {
  DOODLE_CATEGORY_LABELS,
  type DoodleCategory,
  type DoodleDifficulty,
  type DoodleSettings,
} from "./types";

/**
 * DoodleRush word bank and matching helpers.
 *
 * Everything here is pure and server-safe: the browser only ever sees the
 * masked pattern, hint letters, or — once a turn is over — the revealed word.
 * Built-in words carry a category and difficulty; optional host-supplied
 * words are always eligible and tagged `custom` when drawn.
 */

export type BuiltInCategory = Exclude<DoodleCategory, "mixed">;
export type BuiltInDifficulty = Exclude<DoodleDifficulty, "mixed">;
export type WordCategoryTag = BuiltInCategory | "custom";

export interface DoodleWordEntry {
  /** Display spelling. */
  word: string;
  /** Normalized comparison keys accepted in addition to the word itself. */
  aliases: string[];
  category: WordCategoryTag;
  difficulty: DoodleDifficulty;
  /** True for host-supplied list entries (never persisted verbatim in room docs). */
  custom: boolean;
  /** Case/punctuation-insensitive key used for dedupe and usage tracking. */
  key: string;
}

type RawEntry = string | readonly [string, readonly string[]];

const BUILT_IN_BANK: Record<
  BuiltInCategory,
  Record<BuiltInDifficulty, readonly RawEntry[]>
> = {
  animals: {
    easy: [
      "cat",
      "dog",
      "fish",
      "bird",
      "frog",
      "duck",
      "pig",
      "cow",
      "bee",
      "snake",
      "mouse",
      "owl",
    ],
    medium: [
      "elephant",
      "giraffe",
      "penguin",
      "dolphin",
      "rabbit",
      "monkey",
      "turtle",
      "butterfly",
      "kangaroo",
      "octopus",
      "squirrel",
      "hedgehog",
    ],
    hard: [
      ["chameleon", ["chamaeleon"]],
      "chimpanzee",
      "jellyfish",
      "armadillo",
      "salamander",
      "orangutan",
      "platypus",
      "porcupine",
      "rhinoceros",
      ["albatross", ["albatros"]],
      "tarantula",
      "wolverine",
    ],
  },
  food: {
    easy: [
      "apple",
      "banana",
      "pizza",
      "egg",
      "bread",
      "cheese",
      "cake",
      "milk",
      "carrot",
      "orange",
      "cookie",
      "grapes",
    ],
    medium: [
      "pancakes",
      "sandwich",
      "watermelon",
      ["spaghetti", ["pasta"]],
      "popcorn",
      "avocado",
      "cupcake",
      "pineapple",
      "hamburger",
      "strawberry",
      "broccoli",
      "doughnut",
    ],
    hard: [
      ["guacamole", ["guac"]],
      "ratatouille",
      "quesadilla",
      "tiramisu",
      "bruschetta",
      "croissant",
      "pomegranate",
      "asparagus",
      "cinnamon",
      "lasagna",
      ["hummus", ["houmous"]],
      "cauliflower",
    ],
  },
  objects: {
    easy: [
      "chair",
      "table",
      "book",
      "clock",
      "cup",
      "key",
      "hat",
      "shoe",
      "umbrella",
      "lamp",
      "door",
      "ball",
    ],
    medium: [
      "backpack",
      "scissors",
      "lantern",
      "guitar",
      "suitcase",
      "alarm clock",
      "toothbrush",
      "sunglasses",
      "umbrella stand",
      "magnifying glass",
      "telephone",
      "bicycle",
    ],
    hard: [
      ["kaleidoscope", ["kaleidascope"]],
      "typewriter",
      "accordion",
      "chandelier",
      "metronome",
      "hourglass",
      "compass",
      "telescope",
      "gramophone",
      "harmonica",
      "screwdriver",
      "stethoscope",
    ],
  },
  technology: {
    easy: [
      "laptop",
      "phone",
      "camera",
      "monitor",
      "keyboard",
      "television",
      "radio",
      "tablet",
      "robot",
      "printer",
      "watch",
      "battery",
    ],
    medium: [
      "headphones",
      "game controller",
      "smartwatch",
      "drone",
      "smartphone",
      "microphone",
      "speaker",
      "webcam",
      "router",
      "satellite",
      "calculator",
      "projector",
    ],
    hard: [
      "motherboard",
      "hologram",
      "cyborg",
      "algorithm",
      "server rack",
      "electric car",
      "charging station",
      "virtual reality",
      "3d printer",
      "wind turbine",
      "solar panel",
      "vr headset",
    ],
  },
  sports: {
    easy: [
      ["football", ["soccer"]],
      "handball",
      "basketball",
      "tennis",
      "swimming",
      "running",
      "cycling",
      "boxing",
      "skating",
      "baseball",
      "golf",
      "bowling",
    ],
    medium: [
      "volleyball",
      "badminton",
      "gymnastics",
      "skateboarding",
      "surfing",
      "archery",
      "fencing",
      "table tennis",
      "ice hockey",
      "rock climbing",
      "high jump",
      "hurdles",
    ],
    hard: [
      "pole vault",
      "javelin throw",
      "water polo",
      "synchronized swimming",
      "figure skating",
      "snowboarding",
      "mountaineering",
      "hammer throw",
      "triathlon",
      "kayaking",
      "weightlifting",
      "equestrian",
    ],
  },
  entertainment: {
    easy: [
      "movie",
      "music",
      "dance",
      "circus",
      "magic",
      "puppet",
      "clown",
      "drum",
      "party",
      "ticket",
      "stage",
      "concert",
    ],
    medium: [
      "superhero",
      "pirate",
      "ballet",
      "fireworks",
      "karaoke",
      "roller coaster",
      "film camera",
      "orchestra",
      "theatre",
      "video game",
      "cartoon",
      "costume",
    ],
    hard: [
      "ventriloquist",
      "trapeze artist",
      "opera singer",
      "film director",
      "stunt double",
      "soundtrack",
      "documentary",
      "animation",
      "illusionist",
      "choreography",
      "screenplay",
      "blockbuster",
    ],
  },
  places: {
    easy: [
      "beach",
      "park",
      "school",
      "house",
      "castle",
      "bridge",
      "farm",
      "zoo",
      "library",
      "hospital",
      "airport",
      "market",
    ],
    medium: [
      "lighthouse",
      "fountain",
      "courtyard",
      "museum",
      "stadium",
      "train station",
      "amusement park",
      "desert oasis",
      "aquarium",
      "skyscraper",
      "campground",
      "harbour",
    ],
    hard: [
      ["pyramids", ["pyramid", "giza"]],
      "rainforest",
      "space station",
      "submarine",
      "mountain pass",
      "botanical garden",
      "coastal town",
      "medieval village",
      "fishing village",
      "ice hotel",
      "underground city",
      "observatory",
    ],
  },
  nature: {
    easy: [
      "sun",
      "moon",
      "star",
      "tree",
      "cloud",
      "rain",
      "snow",
      "river",
      "flower",
      "mountain",
      "rainbow",
      "leaf",
    ],
    medium: [
      "lightning",
      "waterfall",
      "sunflower",
      "volcano",
      "cactus",
      "mushroom",
      "glacier",
      "island",
      "forest",
      "tornado",
      "sunrise",
      "snowflake",
    ],
    hard: [
      "constellation",
      "lunar eclipse",
      ["aurora borealis", ["northern lights", "aurora"]],
      "canyon",
      "geyser",
      "coral reef",
      "meteor shower",
      "quicksand",
      "mangrove",
      "avalanche",
      "peninsula",
      "rain shadow",
    ],
  },
  professions: {
    easy: [
      "doctor",
      "teacher",
      "chef",
      "farmer",
      "driver",
      "artist",
      "pilot",
      "police officer",
      "firefighter",
      "singer",
      "dentist",
      "baker",
    ],
    medium: [
      "astronaut",
      "detective",
      "mechanic",
      "librarian",
      "photographer",
      "carpenter",
      "scientist",
      "hairdresser",
      "tour guide",
      "lifeguard",
      "plumber",
      "tailor",
    ],
    hard: [
      "archaeologist",
      "meteorologist",
      "blacksmith",
      "choreographer",
      "optician",
      "auctioneer",
      "translator",
      "oceanographer",
      "set designer",
      "puppeteer",
      "winemaker",
      "watchmaker",
    ],
  },
  activities: {
    easy: [
      "sleeping",
      "eating",
      "reading",
      "cooking",
      "walking",
      "singing",
      "dancing",
      "painting",
      "fishing",
      "gardening",
      "shopping",
      "driving",
    ],
    medium: [
      "brushing teeth",
      "washing dishes",
      "walking the dog",
      "riding a bike",
      "taking a photo",
      "blowing bubbles",
      "flying a kite",
      "building a snowman",
      "wrapping a gift",
      "setting the table",
      "watering plants",
      "playing chess",
    ],
    hard: [
      "stargazing",
      "spring cleaning",
      "barbecue party",
      "scuba diving",
      "knitting a sweater",
      "pottery class",
      "yoga at sunrise",
      "campfire storytelling",
      "bird watching",
      "baking a pie",
      "rearranging furniture",
      "learning a language",
    ],
  },
};

/** Label for a drawn word; custom words get their own tag. */
export function wordCategoryLabel(category: WordCategoryTag | null): string {
  if (!category) return "";
  if (category === "custom") return "Custom";
  return DOODLE_CATEGORY_LABELS[category];
}

const BUILT_IN_WORDS: readonly DoodleWordEntry[] = (() => {
  const seen = new Set<string>();
  const entries: DoodleWordEntry[] = [];
  for (const category of Object.keys(BUILT_IN_BANK) as BuiltInCategory[]) {
    for (const difficulty of ["easy", "medium", "hard"] as const) {
      for (const raw of BUILT_IN_BANK[category][difficulty]) {
        const [word, aliasList] = typeof raw === "string" ? [raw, []] : raw;
        const key = wordKey(word);
        // First occurrence wins; the bank itself must not repeat a word.
        if (!key || seen.has(key)) continue;
        seen.add(key);
        entries.push({
          word,
          aliases: [...aliasList],
          category,
          difficulty,
          custom: false,
          key,
        });
      }
    }
  }
  return entries;
})();

/**
 * Normalize a word or guess for comparison.
 *
 * Unicode is compatibility-normalized, lower-cased and stripped of combining
 * marks; punctuation, apostrophes, hyphens and whitespace are removed so
 * "T-shirt", "t shirt" and "tshirt" all match, while unrelated words never
 * become substrings. We deliberately never do partial/substring matching.
 */
export function normalizeWordKey(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Alias kept short for word-bank internals. */
export function wordKey(input: string): string {
  return normalizeWordKey(input);
}

export interface CustomWordValidation {
  words: string[];
  error: string | null;
}

/**
 * Validate and dedupe the host's optional custom word list. Accepts newline
 * or comma separated input; each word is 2–32 visible characters (letters,
 * digits, spaces, hyphens, apostrophes) and is deduped case/punctuation-
 * insensitively, including against itself. At most 100 words are kept.
 */
export function validateCustomWords(raw: unknown): CustomWordValidation {
  if (raw === undefined || raw === null) return { words: [], error: null };
  if (!Array.isArray(raw) || raw.some((item) => typeof item !== "string")) {
    return { words: [], error: "Custom words must be a list of words." };
  }
  const pieces = (raw as string[])
    .flatMap((item) => item.split(/[\n,]+/))
    .map((item) => item.trim().replace(/\s+/g, " "));
  const seen = new Set<string>();
  const words: string[] = [];
  for (const piece of pieces) {
    if (!piece) continue;
    if (piece.length > 32) {
      return {
        words: [],
        error: `Custom words are limited to 32 characters each ("${piece.slice(0, 24)}…").`,
      };
    }
    if (/[\u0000-\u001f\u007f]/.test(piece)) {
      return {
        words: [],
        error: "Custom words cannot contain control characters.",
      };
    }
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\s'’-]*$/u.test(piece)) {
      return {
        words: [],
        error: `"${piece}" is not a valid custom word. Use letters, digits, spaces, hyphens or apostrophes.`,
      };
    }
    if ((piece.match(/\p{L}/gu) ?? []).length < 2) {
      return {
        words: [],
        error: `"${piece}" needs at least two letters.`,
      };
    }
    const key = wordKey(piece);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    words.push(piece);
  }
  if (words.length > 100) {
    return { words: [], error: "Custom word lists are limited to 100 words." };
  }
  return { words, error: null };
}

/** Split a textarea's contents on newlines/commas; convenience for the UI. */
export function parseCustomWordsText(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Build the eligible pool for a room's settings. Custom words are always
 * eligible (tagged `custom`); built-ins are filtered by category/difficulty.
 */
export function wordPool(
  settings: Pick<DoodleSettings, "category" | "difficulty" | "customWords">,
): DoodleWordEntry[] {
  const pool: DoodleWordEntry[] = [];
  const seen = new Set<string>();
  const custom = settings.customWords ?? [];
  for (const raw of custom) {
    const display = raw.trim().replace(/\s+/g, " ");
    const key = wordKey(display);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    pool.push({
      word: display,
      aliases: [],
      category: "custom",
      difficulty: "mixed",
      custom: true,
      key,
    });
  }
  for (const entry of BUILT_IN_WORDS) {
    if (settings.category !== "mixed" && entry.category !== settings.category) {
      continue;
    }
    if (
      settings.difficulty !== "mixed" &&
      entry.difficulty !== settings.difficulty
    ) {
      continue;
    }
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    pool.push(entry);
  }
  // A tiny custom-only configuration can still fall back to the full bank so
  // a match can never get stuck with an empty pool.
  if (pool.length === 0) {
    for (const entry of BUILT_IN_WORDS) {
      if (!seen.has(entry.key)) {
        seen.add(entry.key);
        pool.push(entry);
      }
    }
  }
  return pool;
}

export interface WordChoicePick {
  choices: DoodleWordEntry[];
  /** New usage counts after counting every offered choice as seen. */
  usage: Map<string, number>;
}

/**
 * Pick `count` distinct word choices, preferring words that have been offered
 * the fewest times in this match. Ties are shuffled with the injected RNG so
 * tests stay deterministic while real rooms feel varied.
 */
export function pickWordChoices(
  settings: Pick<DoodleSettings, "category" | "difficulty" | "customWords">,
  count: number,
  usage: ReadonlyMap<string, number>,
  rng: () => number = Math.random,
): WordChoicePick {
  const pool = wordPool(settings);
  const shuffled = shuffle(pool, rng);
  const ordered = [...shuffled].sort(
    (a, b) => (usage.get(a.key) ?? 0) - (usage.get(b.key) ?? 0),
  );
  const choices: DoodleWordEntry[] = [];
  const chosen = new Set<string>();
  for (const entry of ordered) {
    if (chosen.has(entry.key)) continue;
    chosen.add(entry.key);
    choices.push(entry);
    if (choices.length >= count) break;
  }
  // If the pool is smaller than the requested count, cycle unique entries;
  // validation normally prevents this, but never return duplicates.
  const nextUsage = new Map(usage);
  for (const entry of choices) {
    nextUsage.set(entry.key, (nextUsage.get(entry.key) ?? 0) + 1);
  }
  return { choices, usage: nextUsage };
}

/**
 * Normalize a raw guess and compare against a word + aliases. Returns true on
 * an exact normalized match only (no partial/substring matching).
 */
export function isCorrectGuess(
  guess: string,
  word: string,
  aliases: readonly string[] = [],
): boolean {
  const key = normalizeWordKey(guess);
  if (!key) return false;
  if (key === normalizeWordKey(word)) return true;
  return aliases.some((alias) => normalizeWordKey(alias) === key);
}

/** Shuffle a copy of an array (Fisher–Yates) with an injectable RNG. */
export function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const swap = Math.min(Math.max(j, 0), i);
    [out[i], out[swap]] = [out[swap], out[i]];
  }
  return out;
}

/**
 * Choose the character positions hints may reveal during a turn. Distinct
 * characters are preferred first so every hint adds information, and at
 * least one letter always remains hidden (when the word has two or more
 * letters) so hints can never spell out the entire word.
 */
export function buildHintIndices(
  word: string,
  hintCount: number,
  rng: () => number = Math.random,
): number[] {
  const chars = Array.from(word);
  const letters: number[] = [];
  chars.forEach((char, index) => {
    if (/\p{L}/u.test(char)) letters.push(index);
  });
  if (letters.length <= 1 || hintCount <= 0) return [];
  const maxReveal = Math.max(
    0,
    Math.min(letters.length - 1, Math.ceil(letters.length * 0.6)),
  );
  const target = Math.min(hintCount, maxReveal);
  if (target === 0) return [];
  const firstByChar = new Map<string, number>();
  const duplicates: number[] = [];
  for (const index of letters) {
    const key = chars[index].toLowerCase();
    if (!firstByChar.has(key)) firstByChar.set(key, index);
    else duplicates.push(index);
  }
  const distinct = shuffle([...firstByChar.values()], rng);
  const rest = shuffle(duplicates, rng);
  return [...distinct, ...rest].slice(0, target);
}

/**
 * Build the public masked pattern for a word. Letter positions not yet
 * revealed are `null`; spaces, punctuation and revealed letters are returned
 * verbatim. Array.from keeps multi-code-point characters intact.
 */
export function maskedPattern(
  word: string,
  hintIndices: readonly number[],
  hintsRevealed: number,
): Array<string | null> {
  const revealed = new Set(hintIndices.slice(0, Math.max(0, hintsRevealed)));
  return Array.from(word).map((char, index) => {
    if (!/\p{L}/u.test(char)) return char;
    return revealed.has(index) ? char : null;
  });
}

/** The complete word as a public character array (used when results reveal it). */
export function revealedPattern(word: string): string[] {
  return Array.from(word);
}

/** How many hints are due at `elapsedMs / durationMs` for a configured count. */
export function hintsDue(
  hintCount: number,
  elapsedMs: number,
  durationMs: number,
): number {
  if (hintCount <= 0 || durationMs <= 0) return 0;
  const fractions =
    hintCount === 1
      ? [0.5]
      : hintCount === 2
        ? [0.35, 0.65]
        : [0.25, 0.5, 0.75];
  const ratio = Math.min(1, Math.max(0, elapsedMs / durationMs));
  let count = 0;
  for (const threshold of fractions) {
    if (ratio + 1e-9 >= threshold) count += 1;
  }
  return Math.min(hintCount, count);
}

/** Exposed for tests and documentation; do not ship the raw bank to clients. */
export function builtInWordCount(): number {
  return BUILT_IN_WORDS.length;
}

export function builtInWords(): readonly DoodleWordEntry[] {
  return BUILT_IN_WORDS;
}
