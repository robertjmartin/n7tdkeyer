/* N7TD Logger — practice copy checks, by transcript line.
 *
 * The transcript draws a check on the RX line it belongs to, so the marks are
 * looked up by line id. Kept in their own module so the transcript can read
 * them without importing the run engine. Ephemeral: a check is a practice
 * artefact, never stored with the session or exported.
 */

var checks = Object.create(null);

export function setCopyCheck(lineId, check) {
  if (lineId) checks[lineId] = check;
}

export function copyCheckFor(lineId) {
  return checks[lineId] || null;
}

export function clearCopyChecks() {
  checks = Object.create(null);
}
