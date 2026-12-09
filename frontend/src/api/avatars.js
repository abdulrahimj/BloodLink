/* BloodLink — the page's one photo cache and photo-change signal (Business Rule 41). Every <Avatar> reads photos
   through avatarCache, so each one is downloaded once per session; App clears it at sign-out. */

import { apiBlob } from './client.js';
import { avatarPath } from '../lib/avatar.js';
import { createAvatarCache } from '../lib/avatarCache.js';

export const avatarCache = createAvatarCache({
  // A key is "<userId>:<version>"; a user id is a UUID, so it holds no colon of its own.
  load: (key) => {
    const [userId, version] = key.split(':');
    return apiBlob(avatarPath(userId, version));
  },
  toUrl: (blob) => URL.createObjectURL(blob),
  revoke: (url) => URL.revokeObjectURL(url),
});

const PHOTO_CHANGED_EVENT = 'bloodlink:photo-changed';

/** Tells every open screen that the signed-in account's photo changed (the header menu and Settings both change it). */
export function announcePhotoChange(account) {
  window.dispatchEvent(new CustomEvent(PHOTO_CHANGED_EVENT, { detail: account }));
}

/** Calls listener(account) after each photo change; returns the function that stops listening. */
export function onPhotoChange(listener) {
  const handler = (event) => listener(event.detail);
  window.addEventListener(PHOTO_CHANGED_EVENT, handler);
  return () => window.removeEventListener(PHOTO_CHANGED_EVENT, handler);
}
