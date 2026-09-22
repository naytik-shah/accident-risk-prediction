// Plain-language helpers for the "why" copy. The ML baseline is kept out of
// the user-facing reasons.

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "Moderate, mainly from dense fog and ghat hairpins." → "Dense fog and ghat hairpins" */
export function headline(summary) {
  if (!summary) return '';
  return cap(
    summary
      .replace(/^[A-Za-z]+, mainly from /, '')
      .replace(/^[A-Za-z]+ — /, '')
      .replace(/\.$/, ''),
  );
}

export const userReasons = (snap) => (snap?.reasons ?? []).filter((r) => r.component !== 'model' && r.contribution > 0);
