// URL helpers shared by the platform modules.

/** Lowercase a–z, 0–9 and single hyphens. Accents are folded (é → e); other letters dropped. */
export function slugify(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A path from segments, always with a leading slash and no trailing slash ("/" for none). */
export const joinPath = (segments) => `/${segments.filter(Boolean).join('/')}`;

/** Remove a file extension such as .html or .php from the last segment. */
export const stripExtension = (seg) => seg.replace(/\.(html?|php|aspx?|jsp)$/i, '');

