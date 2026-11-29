// The full 300-case suite as one registered set. Importing this module registers the 288 generated cases with the single
// fixture module, so the mock bank APIs, the seed and the evaluation all see exactly the same synthetic bank data.
import { registerGeneratedCases, type SeedCase } from './fixtures/index.ts';
import { fullSuite, generateCases } from './generator.ts';

let registered = false;

/** Registers the generated cases once and returns the 300-case suite (gold, hard-stop, generated). */
export const loadSuite = (): readonly SeedCase[] => {
  if (!registered) {
    registerGeneratedCases(generateCases());
    registered = true;
  }
  return fullSuite();
};
