export default function PasswordVisibilityToggle({ visible, onVisibilityChange }) {
  function show() {
    onVisibilityChange(true);
  }

  function hide() {
    onVisibilityChange(false);
  }

  function handleKeyDown(event) {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      show();
    }
  }

  function handleKeyUp(event) {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      hide();
    }
  }

  return (
    <button
      type="button"
      className="au-password-toggle"
      aria-label={visible ? "Hide password" : "Show password"}
      aria-pressed={visible}
      title="Hold to show password"
      onPointerDown={show}
      onPointerUp={hide}
      onPointerCancel={hide}
      onPointerLeave={hide}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={hide}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
        <circle cx="12" cy="12" r="3" />
        {visible && <path d="m3 3 18 18" />}
      </svg>
    </button>
  );
}