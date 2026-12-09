import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_PHOTO_FILE_BYTES, MAX_ZOOM, MIN_ZOOM, avatarKey, avatarPath, clampCrop, coverScale, cropSource, initialCrop,
  moveCrop, photoActionLabel, photoErrorMessage, photoFileProblem, photoSizeProblem, zoomCrop, zoomLabel,
} from "./avatar.js";

const FRAME = 280;

test("only JPEG, PNG and WebP files of a sensible size are opened", () => {
  assert.equal(photoFileProblem({ type: "image/jpeg", size: 2_000_000 }), null);
  assert.equal(photoFileProblem({ type: "image/png", size: 1 }), null);
  assert.equal(photoFileProblem({ type: "image/webp", size: MAX_PHOTO_FILE_BYTES }), null);
  assert.equal(photoFileProblem({ type: "image/gif", size: 100 }), "Choose a JPEG, PNG or WebP picture.");
  assert.equal(photoFileProblem({ type: "application/pdf", size: 100 }), "Choose a JPEG, PNG or WebP picture.");
  assert.equal(photoFileProblem({ type: "image/jpeg", size: 0 }), "This file is empty. Choose another picture.");
  assert.equal(photoFileProblem({ type: "image/jpeg", size: MAX_PHOTO_FILE_BYTES + 1 }),
    "This picture is too large. Choose one under 10 MB.");
  assert.equal(photoFileProblem(null), "Choose a picture to upload.");
});

test("a picture under 64 pixels on either side is refused, as the server would", () => {
  assert.equal(photoSizeProblem(64, 64), null);
  assert.equal(photoSizeProblem(4000, 3000), null);
  assert.match(photoSizeProblem(63, 500), /at least 64 pixels/);
  assert.match(photoSizeProblem(0, 0), /isn't a picture we can read/);
});

test("the server's word on the photo field wins over its general message", () => {
  assert.equal(photoErrorMessage({ message: "Bad request", fieldErrors: { photo: "This picture is too large." } }),
    "This picture is too large.");
  assert.equal(photoErrorMessage({ message: "Could not reach the BloodLink server." }), "Could not reach the BloodLink server.");
  assert.equal(photoErrorMessage(undefined), "Something went wrong. Please try again.");
});

test("a photo's address and cache key carry its version; no version means no photo", () => {
  assert.equal(avatarPath("a1", 1765000000000), "/api/users/a1/avatar?v=1765000000000");
  assert.equal(avatarKey("a1", 5), "a1:5");
  assert.equal(avatarKey("a1", null), null);
  assert.equal(avatarKey(null, 5), null);
  assert.equal(avatarKey("a1", 0), "a1:0");
});

test("a new crop just covers the frame and is centred", () => {
  const crop = initialCrop(1200, 800, FRAME);
  assert.equal(crop.zoom, 1);
  // The shorter side (800) fills the frame exactly; the wider one overflows equally on both sides.
  const scale = coverScale(1200, 800, FRAME);
  assert.equal(800 * scale, FRAME);
  assert.equal(crop.y, 0);
  assert.equal(crop.x, (FRAME - 1200 * scale) / 2);
  assert.deepEqual(cropSource(crop, FRAME), { sx: 200, sy: 0, size: 800 });
});

test("dragging never leaves an empty edge inside the frame", () => {
  const crop = initialCrop(1200, 800, FRAME);
  const farRight = moveCrop(crop, 10_000, 10_000, FRAME);
  assert.equal(farRight.x, 0);
  assert.equal(farRight.y, 0);
  assert.equal(cropSource(farRight, FRAME).sx, 0);

  const farLeft = moveCrop(crop, -10_000, 0, FRAME);
  assert.ok(Math.abs(cropSource(farLeft, FRAME).sx - 400) < 1e-9); // the right-hand 800 of 1200
});

test("zooming keeps the point under the anchor still and stays within range", () => {
  const crop = initialCrop(1000, 1000, FRAME);
  const zoomed = zoomCrop(crop, 2, FRAME);
  // Centre anchor: the centre of the picture stays at the centre of the frame.
  const source = cropSource(zoomed, FRAME);
  assert.ok(Math.abs(source.size - 500) < 1e-9);
  assert.ok(Math.abs(source.sx - 250) < 1e-9);
  assert.ok(Math.abs(source.sy - 250) < 1e-9);

  assert.equal(zoomCrop(crop, 99, FRAME).zoom, MAX_ZOOM);
  assert.equal(zoomCrop(crop, 0.1, FRAME).zoom, MIN_ZOOM);

  // A corner anchor: zooming in towards the top-left keeps the top-left corner pinned.
  const cornered = zoomCrop(crop, 3, FRAME, { x: 0, y: 0 });
  assert.equal(cornered.x, 0);
  assert.equal(cornered.y, 0);
});

test("zooming back out re-covers the frame", () => {
  const crop = moveCrop(zoomCrop(initialCrop(900, 600, FRAME), 3, FRAME), -500, -300, FRAME);
  const out = zoomCrop(crop, 1, FRAME);
  assert.deepEqual(out, clampCrop(out, FRAME));
  const source = cropSource(out, FRAME);
  assert.ok(source.sx >= 0 && source.sx + source.size <= 900 + 1e-9);
  assert.ok(source.sy >= 0 && source.sy + source.size <= 600 + 1e-9);
});

test("labels", () => {
  assert.equal(zoomLabel(1), "100%");
  assert.equal(zoomLabel(2.504), "250%");
  assert.equal(photoActionLabel({ avatarVersion: null }), "Add a photo");
  assert.equal(photoActionLabel({ avatarVersion: 12 }), "Change photo");
});
