import { expect, test } from "vitest";

test("the package's entry point loads", async () => {
  await expect(import("../src/index.js")).resolves.toBeDefined();
});
