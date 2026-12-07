// Finding someone by phone number.
//
// The same number is written a dozen ways — "+1 (347) 939-7815",
// "347.939.7815", "3479397815", "053-540-2523" — so it can't be matched as
// text. A search that looks like a number is turned into a pattern of its
// digits with anything allowed between them, and only the last nine are
// used, so a country code or a leading 0 doesn't stop it matching.
//
// The pattern is for Postgres's case-insensitive regex match: PostgREST's
// `imatch` operator.

/** The digits pattern for a search that is a phone number, or null when it isn't one. */
export function phonePattern(search: string): string | null {
  const text = search.trim()
  const digits = text.replace(/\D/g, '')
  if (digits.length < 7 || !/^[\d\s()+.\-\/]+$/.test(text)) return null
  // A span of years ("2019-2020") has enough digits but is not a phone number.
  if (/^(19|20)\d\d\s*[-–]\s*(19|20)\d\d$/.test(text)) return null
  return digits.slice(-9).split('').join('[^0-9]*')
}

/** A PostgREST `or` filter matching the pattern in a candidate's phone or WhatsApp number. */
export function phoneOrFilter(pattern: string): string {
  // Quoted, so the brackets and stars in the pattern aren't read as filter syntax.
  return `phone.imatch."${pattern}",whatsapp.imatch."${pattern}"`
}
