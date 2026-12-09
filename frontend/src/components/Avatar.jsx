import React, { useEffect, useState } from "react";
import { avatarCache } from "../api/avatars.js";
import { avatarKey } from "../lib/avatar.js";
import { initials } from "../lib/dates.js";

/* BloodLink — one round avatar (Business Rule 41): the account's photo when it has one, its initials otherwise. The
   initials are always drawn first and the photo fades in over them once downloaded, so nothing jumps; a photo that
   cannot be fetched (removed meanwhile, or the network down) simply leaves the initials. Colours and size come from
   the className each screen already uses for its initials circle; `size` overrides the size. Styles in avatars.css. */

/**
 * label: when given, the avatar is announced as an image with that name; otherwise it is decorative (the name is
 * always written beside it), and screen readers skip it.
 */
export default function Avatar({ userId, version, name, className = "", size, label }) {
  const key = avatarKey(userId, version);
  const [url, setUrl] = useState(() => avatarCache.peek(key));
  // The URL whose picture has finished loading. Held per URL rather than as a flag reset in an effect: a photo already
  // in memory can finish loading before such an effect runs, and resetting the flag then would hide it for good.
  const [loadedUrl, setLoadedUrl] = useState(null);

  useEffect(() => {
    let live = true;
    const held = avatarCache.peek(key);
    setUrl(held);
    if (key && !held) {
      avatarCache.get(key).then((loaded) => { if (live) setUrl(loaded); }).catch(() => {});
    }
    return () => { live = false; };
  }, [key]);

  const style = size ? { width: size, height: size, fontSize: Math.round(size * 0.38) } : undefined;
  return (
    <span
      className={`bl-avatar${url ? " has-photo" : ""} ${className}`}
      style={style}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : "true"}
    >
      <span className="bl-avatar-initials">{initials(name ?? "")}</span>
      {url && (
        <img
          className={`bl-avatar-img${loadedUrl === url ? " is-ready" : ""}`} src={url} alt="" draggable="false"
          onLoad={() => setLoadedUrl(url)} onError={() => setUrl(null)}
        />
      )}
    </span>
  );
}
