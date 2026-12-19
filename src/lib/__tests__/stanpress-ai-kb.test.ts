import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// The lazy knowledge-base asset exactly as exported sites load it,
// generated from Synthexis pseudo_kb.rs by
// scripts/gen-stanpress-ai-kb.mjs. Known-answer cases below are the
// Rust module's own #[test]s ported 1:1 (ordering assertions keep
// the Rust kb_gt/cs_gt shape: the good choice must outscore the bad
// one). canonical() is internal to the asset per its public API, so
// its folding is covered indirectly through fact/kb cases (H2O,
// synonyms, punctuation) rather than called directly.
const kbPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets/stanpress-ai-kb.js",
);
const sandbox: Record<string, unknown> = {
  console,
  module: { exports: {} as Record<string, unknown> },
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(readFileSync(kbPath, "utf8"), sandbox);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const KB = sandbox.StanPressAIKB as any;

function kbGt(q: string, good: string, bad: string) {
  const g = KB.kbBonus(q, good);
  const b = KB.kbBonus(q, bad);
  expect(g, `kbBonus(${JSON.stringify(q)}): ${good}=${g} should beat ${bad}=${b}`)
    .toBeGreaterThan(b);
}
function csGt(q: string, good: string, bad: string) {
  const g = KB.commonsenseBonus(q, good);
  const b = KB.commonsenseBonus(q, bad);
  expect(g, `commonsenseBonus(${JSON.stringify(q)}): ${good}=${g} should beat ${bad}=${b}`)
    .toBeGreaterThan(b);
}

describe("stanpress-ai-kb: API + ported table counts", () => {
  it("exposes factAnswer/kbBonus/commonsenseBonus/stats + module.exports", () => {
    expect(Object.keys(KB).sort()).toEqual(
      ["commonsenseBonus", "factAnswer", "kbBonus", "stats"]);
    expect(typeof KB.factAnswer).toBe("function");
    expect(typeof KB.kbBonus).toBe("function");
    expect(typeof KB.commonsenseBonus).toBe("function");
    expect((sandbox.module as { exports: unknown }).exports).toBe(KB);
  });

  it("every pseudo_kb.rs table ported at its exact Rust entry count", () => {
    expect(KB.stats.source).toContain("pseudo_kb.rs");
    expect(KB.stats.tables).toEqual({
      IRREGULAR: 119,
      SYNONYMS: 240,
      NO_STEM: 62,
      STOPWORDS: 74,
      PATTERNS: 41,
      COUNTRIES: 124,
      AMBIGUOUS_CONTINENT: 9,
      ELEMENTS: 72,
      PLANETS: 8,
      ORDINALS: 16,
      FACT_TRIGGERS: 388,
      ASSOCIATIONS: 234,
      CATEGORIES: 48,
      QUANTITY_UNITS: 28,
      EVENT_YEARS: 34,
      SYNONYM_PAIRS: 153,
      ANTONYM_PAIRS: 159,
      PLAUSIBLE: 227,
      IMPLAUSIBLE: 69,
      EDIBLE: 56,
      INEDIBLE: 34,
      DRINKABLE: 20,
      WEARABLE: 34,
      READABLE: 29,
      SIZE_ORDER: 20,
      OBJECT_SIZE_ORDER: 15,
      SPEED_ORDER: 12,
      WORKS: 76,
      UNITS: 51,
    });
    expect(KB.stats.totalEntries).toBe(2452);
    // The Rust tables_are_internally_sane floors.
    expect(KB.stats.tables.PLANETS).toBe(8);
    expect(KB.stats.tables.COUNTRIES).toBeGreaterThan(80);
    expect(KB.stats.tables.FACT_TRIGGERS).toBeGreaterThan(150);
    expect(KB.stats.tables.ASSOCIATIONS).toBeGreaterThan(100);
    expect(KB.stats.tables.PLAUSIBLE).toBeGreaterThan(100);
  });
});

describe("factAnswer (Rust fact_answer_* tests)", () => {
  it("capitals both directions, continent, currency, ambiguous declines", () => {
    expect(KB.factAnswer("What is the capital of France?")).toBe("Paris");
    expect(KB.factAnswer("What is the capital city of Australia?")).toBe("Canberra");
    expect(KB.factAnswer("Paris is the capital of which country?")).toBe("France");
    expect(KB.factAnswer("What is the capital of Japan?")).toBe("Tokyo");
    expect(KB.factAnswer("Which continent is Kenya in?")).toBe("Africa");
    expect(KB.factAnswer("What is the currency of Japan?")).toBe("yen");
    // Transcontinental: decline rather than assert one continent.
    expect(KB.factAnswer("Which continent is Egypt in?")).toBeNull();
  });

  it("chemistry and physics", () => {
    expect(KB.factAnswer("What is the chemical symbol for gold?")).toBe("Au");
    expect(KB.factAnswer("Which element has the symbol Fe?")).toBe("iron");
    expect(KB.factAnswer("What is the atomic number of carbon?")).toBe("6");
    expect(KB.factAnswer("How many protons are in an oxygen atom?")).toBe("8");
    expect(KB.factAnswer("What is the speed of light in a vacuum?"))
      .toContain("299792458");
    expect(KB.factAnswer("At what temperature does water boil at sea level?"))
      .toContain("100");
    expect(KB.factAnswer("What is the chemical formula for water?")).toBe("H2O");
    expect(KB.factAnswer("What is the SI unit of force?")).toBe("newton");
  });

  it("planets, counts, conversions", () => {
    expect(KB.factAnswer("Which is the third planet from the Sun?")).toBe("Earth");
    expect(KB.factAnswer("What is the largest planet in the solar system?"))
      .toBe("Jupiter");
    expect(KB.factAnswer("How many sides does a hexagon have?")).toBe("6");
    expect(KB.factAnswer("How many legs does a spider have?")).toBe("8");
    expect(KB.factAnswer("How many days are in a leap year?")).toBe("366");
    expect(KB.factAnswer("How many centimetres are in a metre?")).toBe("100");
    expect(KB.factAnswer("How many metres are in a kilometre?")).toBe("1000");
    expect(KB.factAnswer("How many minutes are in an hour?")).toBe("60");
    expect(KB.factAnswer("Convert 2 kilometres to metres")).toBe("2000");
  });

  it("people and history", () => {
    expect(KB.factAnswer("Who wrote Hamlet?")).toBe("William Shakespeare");
    expect(KB.factAnswer("Who painted the Mona Lisa?")).toBe("Leonardo da Vinci");
    expect(KB.factAnswer("Who was the first president of the United States?"))
      .toBe("George Washington");
    expect(KB.factAnswer("In what year did World War II end?")).toBe("1945");
    expect(KB.factAnswer("Who was the first person to walk on the Moon?"))
      .toBe("Neil Armstrong");
    expect(KB.factAnswer("Who discovered penicillin?")).toBe("Alexander Fleming");
  });

  it("biology and geography", () => {
    expect(KB.factAnswer("Which organelle is known as the powerhouse of the cell?"))
      .toContain("mitochondri");
    expect(KB.factAnswer(
      "What gas do plants absorb from the air for photosynthesis?"))
      .toBe("carbon dioxide");
    expect(KB.factAnswer("What is the largest ocean on Earth?"))
      .toBe("Pacific Ocean");
    expect(KB.factAnswer("What is the longest river in the world?")).toBe("Nile");
    expect(KB.factAnswer("How many chambers does the human heart have?")).toBe("4");
    expect(KB.factAnswer("What does GDP stand for?"))
      .toBe("gross domestic product");
  });

  it("declines unknown rather than guessing", () => {
    expect(KB.factAnswer("What is the zorblax coefficient of flibberty?")).toBeNull();
    expect(KB.factAnswer("")).toBeNull();
    expect(KB.factAnswer("Tell me something interesting")).toBeNull();
  });
});

describe("kbBonus (Rust kb_bonus_* tests)", () => {
  it("fact match beats contradiction", () => {
    kbGt("What is the capital of France?", "Paris", "London");
    kbGt("What is the capital of Australia?", "Canberra", "Sydney");
    kbGt("Which organelle is the powerhouse of the cell?",
      "mitochondria", "ribosome");
    kbGt("At what temperature does water boil at sea level?",
      "100 degrees Celsius", "50 degrees Celsius");
    kbGt("What gas do plants absorb for photosynthesis?",
      "carbon dioxide", "oxygen");
    kbGt("In what year did World War II end?", "1945", "1918");
    kbGt("Who wrote Hamlet?", "William Shakespeare", "Charles Dickens");
    kbGt("What is the chemical symbol for gold?", "Au", "Ag");
  });

  it("association and categories", () => {
    kbGt("During inflation, what typically happens?",
      "general prices rise and purchasing power falls",
      "general prices fall and purchasing power rises");
    kbGt("Which of the following is a mammal?", "whale", "shark");
    kbGt("Which of the following is a metal?", "copper", "oxygen");
    kbGt("Which of the following is a planet?", "Mars", "the Moon");
    kbGt("A whale is classified as which type of animal?", "mammal", "fish");
    kbGt("Temperature is measured in which unit?", "kelvin", "newton");
    kbGt("Which word is a synonym of happy?", "joyful", "sad");
    kbGt("Which word is an antonym of hot?", "cold", "warm");
    kbGt("What happens to a plant cell in osmosis across a membrane?",
      "water moves along a concentration gradient",
      "the cell manufactures steel");
  });

  it("negated stems invert", () => {
    kbGt("Which of the following is NOT a mammal?", "shark", "whale");
    kbGt("Which of the following is not the capital of France?",
      "London", "Paris");
    kbGt("All of the following are metals EXCEPT:", "oxygen", "copper");
  });

  it("unknown is exactly zero and scores stay in -3..=6", () => {
    expect(KB.kbBonus("What is the zorblax coefficient?", "flibberty")).toBe(0.0);
    expect(KB.kbBonus("", "Paris")).toBe(0.0);
    expect(KB.kbBonus("What is the capital of France?", "")).toBe(0.0);
    for (const [q, c] of [
      ["What is the capital of France?",
        "Paris, the capital of France in Europe, euro"],
      ["Which is a mammal?", "dog cat whale horse elephant human"],
      ["What is the speed of light in a vacuum?",
        "299792458 metres per second"],
    ]) {
      const v = KB.kbBonus(q, c);
      expect(v, `kbBonus out of range: ${v}`).toBeGreaterThanOrEqual(-3.0);
      expect(v, `kbBonus out of range: ${v}`).toBeLessThanOrEqual(6.0);
    }
  });
});

describe("commonsenseBonus (Rust commonsense_* tests)", () => {
  it("tools and locations", () => {
    csGt("What should you use to cut a loaf of bread?", "a knife", "a spoon");
    csGt("What tool do you use to hammer a nail into wood?",
      "a hammer", "a screwdriver");
    csGt("Where can you borrow books to read?", "a library", "a supermarket");
    csGt("Where do you catch a flight?", "an airport", "a harbour");
    csGt("What do you use to measure temperature?", "a thermometer", "a ruler");
    csGt("Where does a doctor work?", "a hospital", "a school");
    csGt("Where do fish live?", "in water in a river", "in a tree nest");
  });

  it("materials and causal", () => {
    csGt("Which material should electrical wire be made of to conduct electricity?",
      "copper", "plastic");
    csGt("Which material is a good electrical insulator?", "rubber", "copper");
    csGt("After heavy rain, the streets become:",
      "wet with puddles", "completely dry and dusty");
    csGt("What happens to ice left out in the sun?",
      "it melts into water", "it freezes harder");
    csGt("What happens if you drop a glass bottle on concrete?",
      "it breaks into pieces", "it bounces back unharmed");
    csGt("What happens to a plant that is not watered for weeks?",
      "it wilts and may die", "it grows faster and greener");
    csGt("How do you put out a small fire safely?",
      "use a fire extinguisher", "pour petrol on it");
  });

  it("everyday categories", () => {
    csGt("What would you eat for lunch?", "a sandwich", "a rock");
    csGt("You are thirsty. What should you drink?",
      "a glass of water", "a cup of sand");
    csGt("What do you wear on a cold winter day?",
      "a warm coat and gloves", "a swimsuit");
    csGt("What can you read for information?", "a newspaper", "a shoe");
    csGt("How should you cross the road safely?",
      "look both ways and use a crossing", "run across without looking");
    csGt("Someone has helped you. What should you say?",
      "thank you", "nothing at all, walk away");
  });

  it("comparisons and negation", () => {
    csGt("Which is larger, an elephant or a mouse?", "elephant", "mouse");
    csGt("Which is smaller, an elephant or a mouse?", "mouse", "elephant");
    csGt("Which is faster, a cheetah or a turtle?", "cheetah", "turtle");
    csGt("Which of the following is NOT edible food to eat for lunch?",
      "a rock", "a sandwich");
  });

  it("unknown is exactly zero and scores stay in -4..=4", () => {
    expect(KB.commonsenseBonus("What is the zorblax coefficient?", "flibberty"))
      .toBe(0.0);
    expect(KB.commonsenseBonus("", "a knife")).toBe(0.0);
    const v = KB.commonsenseBonus(
      "What should you use to cut bread, hammer a nail and dig a hole?",
      "a knife, a hammer and a shovel",
    );
    expect(v, `commonsenseBonus out of range: ${v}`).toBeGreaterThanOrEqual(-4.0);
    expect(v, `commonsenseBonus out of range: ${v}`).toBeLessThanOrEqual(4.0);
  });
});
