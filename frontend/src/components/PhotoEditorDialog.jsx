import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getMyAccount, removeMyPhoto, uploadMyPhoto } from "../api/account.js";
import { announcePhotoChange, avatarCache } from "../api/avatars.js";
import {
  MAX_ZOOM, MIN_ZOOM, PHOTO_ACCEPT, PHOTO_OUTPUT_SIZE, PHOTO_PRIVACY_NOTE, UPLOADS_DISABLED_CODE, avatarKey,
  cropScale, cropSource, initialCrop, moveCrop, photoErrorMessage, photoFileProblem, photoSizeProblem, zoomCrop,
  zoomLabel,
} from "../lib/avatar.js";
import Avatar from "./Avatar.jsx";

/* BloodLink — the profile photo editor (Business Rule 41), opened from the header's account menu and from Profile
   Settings. Two steps in one dialog:
     1. Choose: drop a picture, pick one, or paste one; the current photo with Remove (confirmed); who can see it.
     2. Position: the picture under a round frame — drag it, zoom with the slider, the scroll wheel, a pinch or the
        keyboard — with live previews at the sizes BloodLink shows it. Save crops it in the browser to a 512 px JPEG
        (about 50 KB, kind to mobile data) and sends that; the server checks and re-encodes it again.
   Crop arithmetic and wording live in lib/avatar.js (tested). Styles in avatars.css (bl-ph-*). */

const PREVIEW_SIZES = [
  { size: 72, label: "Settings" },
  { size: 40, label: "Header" },
  { size: 28, label: "Lists" },
];

/** The frame's diameter: 280 px, smaller on a narrow phone so the dialog never scrolls sideways. */
function frameSizeFor(viewportWidth) {
  return Math.max(200, Math.min(280, viewportWidth - 120));
}

/** The keyboard focusable controls inside an element, for keeping Tab inside the dialog. */
function focusables(root) {
  if (!root) return [];
  return Array.from(root.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
  )).filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/**
 * account: the caller's account when the opener already has it (Profile Settings); otherwise it is read here, for the
 * current photo and whether uploads are turned on. onSaved(account) runs after a save or a removal.
 */
export default function PhotoEditorDialog({ user, account: givenAccount, onClose, onSaved }) {
  const [account, setAccount] = useState(givenAccount ?? null);
  const [step, setStep] = useState("choose");
  const [source, setSource] = useState(null); // { url, image, width, height }
  const [crop, setCrop] = useState(null);
  const [frame] = useState(() => frameSizeFor(window.innerWidth));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // "open" | "save" | "remove"
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [dragging, setDragging] = useState(false);

  const dialogRef = useRef(null);
  const fileRef = useRef(null);
  const chooseRef = useRef(null);
  const stageRef = useRef(null);
  const removeCancelRef = useRef(null);
  const returnFocusRef = useRef(document.activeElement);
  const pointers = useRef(new Map());
  const gesture = useRef(null);

  const person = account ?? user;
  const hasPhoto = person?.avatarVersion != null;
  const uploadsEnabled = account ? account.photoUploadsEnabled !== false : true;

  // The opener's account may not say whether uploads are on (the header menu has only the signed-in summary).
  useEffect(() => {
    if (givenAccount) return undefined;
    let live = true;
    getMyAccount().then((loaded) => { if (live) setAccount(loaded); }).catch(() => {});
    return () => { live = false; };
  }, [givenAccount]);

  // Focus: the main action of each step; back to whatever opened the dialog when it closes.
  useEffect(() => {
    const opener = returnFocusRef.current;
    return () => { if (opener && typeof opener.focus === "function") opener.focus(); };
  }, []);
  useLayoutEffect(() => {
    if (step === "crop") stageRef.current?.focus();
    else (chooseRef.current ?? focusables(dialogRef.current)[0])?.focus();
  }, [step]);
  useEffect(() => { if (confirmingRemove) removeCancelRef.current?.focus(); }, [confirmingRemove]);

  // The picture's object URL is freed when it is replaced or the dialog closes.
  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url); }, [source]);

  // Escape steps back (an open confirmation first), Tab stays inside, a pasted picture opens. Never while saving.
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (busy === "save" || busy === "remove") return;
        if (confirmingRemove) setConfirmingRemove(false);
        else close();
      } else if (event.key === "Tab") {
        const items = focusables(dialogRef.current);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const inside = dialogRef.current.contains(document.activeElement);
        if (event.shiftKey && (document.activeElement === first || !inside)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !inside)) { event.preventDefault(); first.focus(); }
      }
    }
    function onPaste(event) {
      if (step !== "choose" || !uploadsEnabled) return;
      const file = Array.from(event.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file) { event.preventDefault(); openFile(file); }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("paste", onPaste);
    };
  });

  // The scroll wheel zooms around the pointer. Added by hand: React's wheel listener cannot stop the page scrolling.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || step !== "crop") return undefined;
    function onWheel(event) {
      event.preventDefault();
      const point = framePoint(event);
      setCrop((current) => current && zoomCrop(current, current.zoom * Math.exp(-event.deltaY * 0.0015), frame, point));
    }
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [step, frame]);

  function close() {
    if (busy === "save" || busy === "remove") return;
    onClose();
  }

  /** Opens a chosen, dropped or pasted file: checked, decoded, then shown in the frame at its starting crop. */
  async function openFile(file) {
    setError(null);
    const problem = photoFileProblem(file);
    if (problem) { setError(problem); return; }
    setBusy("open");
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      await image.decode();
      // The browser applies a phone photo's rotation, so these are the picture's upright size.
      const sizeProblem = photoSizeProblem(image.naturalWidth, image.naturalHeight);
      if (sizeProblem) throw new Error(sizeProblem);
      setSource({ url, image, width: image.naturalWidth, height: image.naturalHeight });
      setCrop(initialCrop(image.naturalWidth, image.naturalHeight, frame));
      setStep("crop");
    } catch (err) {
      URL.revokeObjectURL(url);
      setError(err?.message?.startsWith("This") ? err.message
        : "This file isn't a picture we can read. Choose a JPEG, PNG or WebP photo.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  /** Draws the framed square into a 512 px JPEG and saves it; the new photo shows everywhere at once. */
  async function save() {
    if (!source || !crop || busy) return;
    setBusy("save");
    setError(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = PHOTO_OUTPUT_SIZE;
      canvas.height = PHOTO_OUTPUT_SIZE;
      const context = canvas.getContext("2d");
      context.fillStyle = "#FFFFFF";
      context.fillRect(0, 0, PHOTO_OUTPUT_SIZE, PHOTO_OUTPUT_SIZE);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      const { sx, sy, size } = cropSource(crop, frame);
      context.drawImage(source.image, sx, sy, size, size, 0, 0, PHOTO_OUTPUT_SIZE, PHOTO_OUTPUT_SIZE);
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("Could not prepare the photo."))), "image/jpeg", 0.9);
      });

      const saved = await uploadMyPhoto(blob);
      // The picture just made is the photo: show it without downloading it back.
      avatarCache.put(avatarKey(saved.id, saved.avatarVersion), blob);
      finish(saved);
    } catch (err) {
      if (err?.code === UPLOADS_DISABLED_CODE) setAccount((current) => current && { ...current, photoUploadsEnabled: false });
      setError(photoErrorMessage(err));
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("remove");
    setError(null);
    try {
      finish(await removeMyPhoto());
    } catch (err) {
      setError(photoErrorMessage(err));
      setConfirmingRemove(false);
      setBusy(null);
    }
  }

  function finish(saved) {
    setAccount(saved);
    announcePhotoChange(saved);
    onSaved?.(saved);
    onClose();
  }

  /** Where an event happened, in frame pixels (the frame sits inside the stage's padding). */
  function framePoint(event) {
    const box = stageRef.current.getBoundingClientRect();
    const pad = (box.width - frame) / 2;
    return { x: event.clientX - box.left - pad, y: event.clientY - box.top - pad };
  }

  // One pointer drags; two pinch-zoom around their midpoint.
  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    stageRef.current.setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, framePoint(event));
    gesture.current = null;
    setDragging(true);
  }
  function onPointerMove(event) {
    if (!pointers.current.has(event.pointerId)) return;
    const previous = pointers.current.get(event.pointerId);
    const point = framePoint(event);
    pointers.current.set(event.pointerId, point);
    const points = Array.from(pointers.current.values());
    if (points.length >= 2) {
      const [a, b] = points;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (!gesture.current) gesture.current = { distance, zoom: crop.zoom };
      setCrop((current) => zoomCrop(current, gesture.current.zoom * (distance / gesture.current.distance), frame, middle));
    } else {
      setCrop((current) => moveCrop(current, point.x - previous.x, point.y - previous.y, frame));
    }
  }
  function onPointerUp(event) {
    pointers.current.delete(event.pointerId);
    gesture.current = null;
    if (pointers.current.size === 0) setDragging(false);
  }

  function onStageKeyDown(event) {
    // Arrows move the photo the way they point; Shift moves it further.
    const by = event.shiftKey ? 40 : 10;
    const moves = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] };
    if (moves[event.key]) {
      event.preventDefault();
      setCrop((current) => moveCrop(current, moves[event.key][0], moves[event.key][1], frame));
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setCrop((current) => zoomCrop(current, current.zoom + 0.1, frame));
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      setCrop((current) => zoomCrop(current, current.zoom - 0.1, frame));
    } else if (event.key === "0") {
      event.preventDefault();
      setCrop(initialCrop(source.width, source.height, frame));
    }
  }

  const saving = busy === "save";
  const title = step === "crop" ? "Position your photo" : "Profile photo";
  const subtitle = step === "crop"
    ? "Drag to move it, and zoom so your face fills the circle."
    : hasPhoto ? "Choose a new photo, or remove the one you have." : "Add a photo so your account is easy to recognise.";

  return (
    <div className="bl-ph-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div
        ref={dialogRef} className={`bl-ph-dialog bl-ph-dialog--${step}`} role="dialog" aria-modal="true"
        aria-labelledby="bl-ph-title" aria-describedby="bl-ph-sub"
      >
        <div className="bl-ph-head">
          <div>
            <h2 className="bl-ph-title" id="bl-ph-title">{title}</h2>
            <p className="bl-ph-sub" id="bl-ph-sub">{subtitle}</p>
          </div>
          <button type="button" className="bl-ph-x" aria-label="Close" onClick={close} disabled={saving || busy === "remove"}>
            <CloseIcon />
          </button>
        </div>

        {step === "choose" && (
          <div className="bl-ph-body">
            {uploadsEnabled ? (
              <div
                className={`bl-ph-drop${dragOver ? " is-over" : ""}`}
                onDragEnter={(event) => { event.preventDefault(); setDragOver(true); }}
                onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragOver(false); }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragOver(false);
                  const file = event.dataTransfer.files?.[0];
                  if (file) openFile(file);
                }}
              >
                <span className="bl-ph-drop-art" aria-hidden="true"><ImageIcon /></span>
                <div className="bl-ph-drop-title">{dragOver ? "Drop it here" : "Drag a photo here"}</div>
                <div className="bl-ph-drop-or">or</div>
                <button
                  type="button" ref={chooseRef} className="bl-ph-btn bl-ph-btn--primary"
                  onClick={() => fileRef.current?.click()} disabled={busy === "open"}
                >
                  <UploadIcon />{busy === "open" ? "Opening…" : "Choose a photo"}
                </button>
                <div className="bl-ph-drop-hint">JPEG, PNG or WebP, up to 10 MB. You can position it next.</div>
                <input
                  ref={fileRef} type="file" accept={PHOTO_ACCEPT} className="bl-ph-file" tabIndex={-1} aria-hidden="true"
                  onChange={(event) => { const file = event.target.files?.[0]; if (file) openFile(file); }}
                />
              </div>
            ) : (
              <div className="bl-ph-off" role="note">
                <span className="bl-ph-off-icon" aria-hidden="true"><InfoIcon /></span>
                <div>
                  <div className="bl-ph-off-title">Photo uploads are turned off on this server.</div>
                  <div className="bl-ph-off-text">
                    {hasPhoto ? "You can still remove your current photo." : "Your initials are shown instead."}
                  </div>
                </div>
              </div>
            )}

            {hasPhoto && (
              <div className={`bl-ph-current${confirmingRemove ? " is-confirming" : ""}`}>
                <Avatar userId={person.id} version={person.avatarVersion} name={person.fullName} className="bl-ph-current-av" />
                {confirmingRemove ? (
                  <div className="bl-ph-current-text" role="group" aria-label="Confirm removal">
                    <div className="bl-ph-current-title">Remove your photo?</div>
                    <div className="bl-ph-current-note">Your initials will show instead.</div>
                  </div>
                ) : (
                  <div className="bl-ph-current-text">
                    <div className="bl-ph-current-title">Current photo</div>
                    <div className="bl-ph-current-note">Shown on your account across BloodLink.</div>
                  </div>
                )}
                {confirmingRemove ? (
                  <div className="bl-ph-current-actions">
                    <button type="button" ref={removeCancelRef} className="bl-ph-btn" onClick={() => setConfirmingRemove(false)} disabled={busy === "remove"}>
                      Cancel
                    </button>
                    <button type="button" className="bl-ph-btn bl-ph-btn--danger" onClick={remove} disabled={busy === "remove"}>
                      {busy === "remove" ? "Removing…" : "Remove photo"}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="bl-ph-btn bl-ph-btn--quiet-danger" onClick={() => { setError(null); setConfirmingRemove(true); }}>
                    <TrashIcon />Remove
                  </button>
                )}
              </div>
            )}

            {error && <div className="bl-ph-error" role="alert"><AlertIcon />{error}</div>}
            <div className="bl-ph-privacy"><LockIcon />{PHOTO_PRIVACY_NOTE}</div>
          </div>
        )}

        {step === "crop" && source && crop && (
          <>
            <div className="bl-ph-body bl-ph-crop">
              <div className="bl-ph-editor">
                <div
                  ref={stageRef}
                  className={`bl-ph-stage${dragging ? " is-dragging" : ""}`}
                  style={{ "--bl-ph-frame": `${frame}px` }}
                  tabIndex={0}
                  role="group"
                  aria-roledescription="photo position"
                  aria-label="Photo position. Arrow keys move the photo, plus and minus zoom, 0 resets."
                  onPointerDown={onPointerDown} onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
                  onKeyDown={onStageKeyDown}
                >
                  <CroppedImage source={source} crop={crop} frame={frame} display={frame} offset="var(--bl-ph-pad)" />
                  <div className="bl-ph-mask" aria-hidden="true">
                    <span className="bl-ph-grid" />
                  </div>
                </div>

                <div className="bl-ph-zoom">
                  <button
                    type="button" className="bl-ph-icon-btn" aria-label="Zoom out"
                    onClick={() => setCrop((current) => zoomCrop(current, current.zoom - 0.25, frame))}
                    disabled={crop.zoom <= MIN_ZOOM}
                  >
                    <MinusIcon />
                  </button>
                  <input
                    type="range" className="bl-ph-range" min={MIN_ZOOM} max={MAX_ZOOM} step="0.01" value={crop.zoom}
                    aria-label="Zoom" aria-valuetext={zoomLabel(crop.zoom)}
                    style={{ "--bl-ph-fill": `${((crop.zoom - MIN_ZOOM) / (MAX_ZOOM - MIN_ZOOM)) * 100}%` }}
                    onChange={(event) => setCrop((current) => zoomCrop(current, Number(event.target.value), frame))}
                  />
                  <button
                    type="button" className="bl-ph-icon-btn" aria-label="Zoom in"
                    onClick={() => setCrop((current) => zoomCrop(current, current.zoom + 0.25, frame))}
                    disabled={crop.zoom >= MAX_ZOOM}
                  >
                    <PlusIcon />
                  </button>
                  <span className="bl-ph-zoom-value" aria-hidden="true">{zoomLabel(crop.zoom)}</span>
                </div>
              </div>

              <aside className="bl-ph-side" aria-label="Preview">
                <div className="bl-ph-side-title">Preview</div>
                <div className="bl-ph-previews">
                  {PREVIEW_SIZES.map(({ size, label }) => (
                    <figure className="bl-ph-preview" key={size}>
                      <span className="bl-ph-preview-circle" style={{ width: size, height: size }}>
                        <CroppedImage source={source} crop={crop} frame={frame} display={size} offset="0px" />
                      </span>
                      <figcaption>{label}</figcaption>
                    </figure>
                  ))}
                </div>
                <button
                  type="button" className="bl-ph-link" onClick={() => setCrop(initialCrop(source.width, source.height, frame))}
                  disabled={crop.zoom === MIN_ZOOM && crop.x === initialCrop(source.width, source.height, frame).x
                    && crop.y === initialCrop(source.width, source.height, frame).y}
                >
                  <ResetIcon />Reset position
                </button>
                <p className="bl-ph-keys">Tip: arrow keys move it, + and − zoom.</p>
              </aside>
            </div>

            {error && <div className="bl-ph-error bl-ph-error--crop" role="alert"><AlertIcon />{error}</div>}

            <div className="bl-ph-foot">
              <button
                type="button" className="bl-ph-btn bl-ph-btn--ghost" disabled={saving}
                onClick={() => { setError(null); setStep("choose"); setSource(null); setCrop(null); }}
              >
                <BackIcon />Choose another
              </button>
              <div className="bl-ph-foot-right">
                <button type="button" className="bl-ph-btn" onClick={close} disabled={saving}>Cancel</button>
                <button type="button" className="bl-ph-btn bl-ph-btn--primary" onClick={save} disabled={saving || !uploadsEnabled}>
                  {saving ? <><span className="bl-ph-spinner" aria-hidden="true" />Saving…</> : "Save photo"}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The picture as the crop places it, drawn at `display` pixels for a frame of `frame` pixels: the editor itself
 * (display = frame) and each preview circle (display = its size) are the same picture, scaled.
 */
function CroppedImage({ source, crop, frame, display, offset }) {
  const ratio = display / frame;
  const scale = cropScale(crop, frame) * ratio;
  return (
    <img
      className="bl-ph-img" src={source.url} alt="" draggable="false"
      style={{
        width: source.width * scale, height: source.height * scale,
        left: `calc(${offset} + ${crop.x * ratio}px)`, top: `calc(${offset} + ${crop.y * ratio}px)`,
      }}
    />
  );
}

function Svg({ children, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  );
}
function CloseIcon() { return <Svg><path d="M18 6 6 18M6 6l12 12" /></Svg>; }
function ImageIcon() {
  return <Svg size={28}><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" /></Svg>;
}
function UploadIcon() { return <Svg size={17}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" /></Svg>; }
function TrashIcon() { return <Svg size={16}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></Svg>; }
function LockIcon() { return <Svg size={15}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></Svg>; }
function AlertIcon() { return <Svg size={16}><circle cx="12" cy="12" r="9" /><path d="M12 8v4M12 16h.01" /></Svg>; }
function InfoIcon() { return <Svg size={18}><circle cx="12" cy="12" r="9" /><path d="M12 16v-4M12 8h.01" /></Svg>; }
function MinusIcon() { return <Svg size={16}><path d="M5 12h14" /></Svg>; }
function PlusIcon() { return <Svg size={16}><path d="M12 5v14M5 12h14" /></Svg>; }
function ResetIcon() { return <Svg size={15}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></Svg>; }
function BackIcon() { return <Svg size={16}><path d="m15 18-6-6 6-6" /></Svg>; }
