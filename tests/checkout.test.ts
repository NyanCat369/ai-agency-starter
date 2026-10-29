import { test } from "node:test";
import assert from "node:assert/strict";
import { checkoutEnabled } from "../lib/checkout.ts";

test("checkout is off unless explicitly enabled", () => {
  assert.equal(checkoutEnabled(undefined), false);
  assert.equal(checkoutEnabled(""), false);
  assert.equal(checkoutEnabled("false"), false);
  assert.equal(checkoutEnabled("1"), false);
  assert.equal(checkoutEnabled("yes"), false);
});

test("checkout can be enabled with true", () => {
  assert.equal(checkoutEnabled("true"), true);
  assert.equal(checkoutEnabled(" TRUE "), true);
});
