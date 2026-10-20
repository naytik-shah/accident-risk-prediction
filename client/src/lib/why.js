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

// In the statewide view the v1 model is a near-constant baseline, so it is never given as a reason. In MMR the
// hotspot model is trained on real data and its road-feature reasons are shown (TRD §13-§14).
export const userReasons = (snap) =>
  (snap?.reasons ?? []).filter((r) => (snap?.region === 'mmr' || r.component !== 'model') && r.contribution > 0);
