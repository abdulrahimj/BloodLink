/* BloodLink — profile photos (Business Rule 41): the crop arithmetic, file checks and wording, kept here so they
   are tested (avatar.test.js). The server re-checks every picture; these only spare the person a wasted upload.

   The crop editor shows the picture under a round frame of `frame` pixels. A crop is
   { width, height, zoom, x, y }: the picture's own size in pixels, the zoom (1 = the picture just covers the frame),
   and where the picture's top-left corner sits relative to the frame's, in screen pixels. The picture always covers
   the whole frame, so the saved square never has an empty edge. */

/** Picture types offered by the file chooser. The browser re-encodes whatever it opens as a JPEG before upload. */
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";

/** The largest file the browser will open (it is shrunk to about 50 KB before it is sent). */
export const MAX_PHOTO_FILE_BYTES = 10 * 1024 * 1024;

/** Smaller than this (either side) and the server refuses it: the photo would only be a blur. */
export const MIN_PHOTO_SIDE = 64;

/** The square, in pixels, the browser sends: twice the stored 256, so the server's reduction stays sharp. */
export const PHOTO_OUTPUT_SIZE = 512;

/** The zoom slider's range: 1 just covers the frame; 4 is close enough to frame a face in a group photo. */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

/** The ApiError code the server sends when uploads are turned off (the public demo). */
export const UPLOADS_DISABLED_CODE = "PHOTO_UPLOADS_DISABLED";

/** Shown in the editor and in Settings: who can see a photo (Business Rule 41's data minimisation). */
export const PHOTO_PRIVACY_NOTE = "Only you and BloodLink administrators can see your photo.";

const ACCEPTED_TYPES = new Set(PHOTO_ACCEPT.split(","));

/** Why a chosen file cannot be used, in words for the person who chose it, or null when it can. */
export function photoFileProblem(file) {
  if (!file) return "Choose a picture to upload.";
  if (!ACCEPTED_TYPES.has(file.type)) return "Choose a JPEG, PNG or WebP picture.";
  if (file.size === 0) return "This file is empty. Choose another picture.";
  if (file.size > MAX_PHOTO_FILE_BYTES) return "This picture is too large. Choose one under 10 MB.";
  return null;
}

/** Why an opened picture is unusable because of its size, or null. */
export function photoSizeProblem(width, height) {
  if (!(width > 0 && height > 0)) return "This file isn't a picture we can read. Choose a JPEG, PNG or WebP photo.";
  if (Math.min(width, height) < MIN_PHOTO_SIDE) {
    return `This picture is too small. Choose one at least ${MIN_PHOTO_SIDE} pixels across.`;
  }
  return null;
}

/** The sentence to show for a failed save or removal: the server's word on the photo itself, else its message. */
export function photoErrorMessage(err) {
  return err?.fieldErrors?.photo ?? err?.message ?? "Something went wrong. Please try again.";
}

/** The address of an account's photo; the version makes a changed photo a new address. */
export function avatarPath(userId, version) {
  return `/api/users/${encodeURIComponent(userId)}/avatar?v=${encodeURIComponent(version)}`;
}

/** The cache key of one version of one account's photo, or null when there is no photo to show. */
export function avatarKey(userId, version) {
  return userId && version != null ? `${userId}:${version}` : null;
}

/** Keeps a number within [min, max]. */
export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Screen pixels per picture pixel at zoom 1: the scale at which the picture's shorter side just fills the frame. */
export function coverScale(width, height, frame) {
  return frame / Math.min(width, height);
}

/** Screen pixels per picture pixel for this crop. */
export function cropScale(crop, frame) {
  return coverScale(crop.width, crop.height, frame) * crop.zoom;
}

/** Moves the picture back so it covers the whole frame: no empty edge can show inside the circle. */
export function clampCrop(crop, frame) {
  const scale = cropScale(crop, frame);
  return {
    ...crop,
    x: clamp(crop.x, frame - crop.width * scale, 0),
    y: clamp(crop.y, frame - crop.height * scale, 0),
  };
}

/** A picture's starting crop: zoom 1, centred. */
export function initialCrop(width, height, frame) {
  const scale = coverScale(width, height, frame);
  return { width, height, zoom: MIN_ZOOM, x: (frame - width * scale) / 2, y: (frame - height * scale) / 2 };
}

/**
 * The crop at a new zoom, keeping the point under `anchor` (frame pixels; the frame's centre by default) where it
 * is, the way a pinch or a scroll-wheel zoom feels natural.
 */
export function zoomCrop(crop, zoom, frame, anchor = { x: frame / 2, y: frame / 2 }) {
  const nextZoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  const before = cropScale(crop, frame);
  const after = cropScale({ ...crop, zoom: nextZoom }, frame);
  // The picture pixel under the anchor stays under it.
  const px = (anchor.x - crop.x) / before;
  const py = (anchor.y - crop.y) / before;
  return clampCrop({ ...crop, zoom: nextZoom, x: anchor.x - px * after, y: anchor.y - py * after }, frame);
}

/** The crop moved by (dx, dy) screen pixels, kept covering the frame. */
export function moveCrop(crop, dx, dy, frame) {
  return clampCrop({ ...crop, x: crop.x + dx, y: crop.y + dy }, frame);
}

/** The square of the picture inside the frame, in picture pixels: what is drawn into the saved photo. */
export function cropSource(crop, frame) {
  const scale = cropScale(crop, frame);
  const size = frame / scale;
  return {
    sx: clamp(-crop.x / scale, 0, crop.width - size),
    sy: clamp(-crop.y / scale, 0, crop.height - size),
    size,
  };
}

/** The zoom as the slider's percentage label: "100%", "250%". */
export function zoomLabel(zoom) {
  return `${Math.round(zoom * 100)}%`;
}

/** The account menu's role line. */
export const ROLE_LABELS = {
  DONOR: "Donor",
  HOSPITAL_STAFF: "Hospital Staff",
  BLOOD_BANK_STAFF: "Blood Bank Staff",
  ADMIN: "Administrator",
};

/** The account menu's photo item: "Add a photo" before there is one, "Change photo" after. */
export function photoActionLabel(user) {
  return user?.avatarVersion != null ? "Change photo" : "Add a photo";
}
