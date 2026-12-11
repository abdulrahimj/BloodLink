import { test } from "node:test";
import assert from "node:assert/strict";
import { BAR_FACES, barFaceStyle, barFaces } from "./barFaces.js";

test("the app's chart colours get the Admin Dashboard's faces, whatever the letter case", () => {
  assert.deepEqual(barFaces("#1c3a5e"), { front: "#1C3A5E", top: "#52759A", side: "#102944" });
  assert.equal(barFaces("#C8102E").top, "#F06B7D");
  assert.match(barFaces("#C8102E").front, /^linear-gradient/);
  for (const faces of Object.values(BAR_FACES)) assert.ok(faces.front && faces.top && faces.side);
});

test("another colour still gets a lighter top and a darker side", () => {
  const faces = barFaces("#2F6DB5");
  assert.equal(faces.front, "#2F6DB5");
  assert.match(faces.top, /color-mix\(in srgb, #2F6DB5 \d+%, white\)/);
  assert.match(faces.side, /color-mix\(in srgb, #2F6DB5 \d+%, black\)/);
});

test("barFaceStyle gives the three custom properties the stylesheet reads", () => {
  assert.deepEqual(barFaceStyle("#1E7F45"), { "--bar-front": "#1E7F45", "--bar-top": "#5FB383", "--bar-side": "#145A30" });
});
