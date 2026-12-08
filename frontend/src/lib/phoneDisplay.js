/* BloodLink — how a stored phone number is shown. Display only: what is stored and compared is Business Rule 13's
   one format, decided by the server's PhoneNumber.normalize. */

/** "+232 76 900 001" from the stored "+23276900001", grouped the way the number is read aloud; anything else is
 *  shown exactly as stored rather than guessed at. */
export function formatPhoneForDisplay(phone) {
  const match = /^\+232(\d{2})(\d{3})(\d{3})$/.exec(phone ?? "");
  return match ? `+232 ${match[1]} ${match[2]} ${match[3]}` : (phone ?? "");
}
