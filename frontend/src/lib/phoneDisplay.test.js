import { test } from "node:test";
import assert from "node:assert/strict";

import { formatPhoneForDisplay } from "./phoneDisplay.js";

test("phone numbers are grouped for reading, and anything not in the stored format is shown as it is", () => {
  assert.equal(formatPhoneForDisplay("+23276900001"), "+232 76 900 001");
  assert.equal(formatPhoneForDisplay("+23230123456"), "+232 30 123 456");
  assert.equal(formatPhoneForDisplay("076900001"), "076900001");
  assert.equal(formatPhoneForDisplay(null), "");
});
