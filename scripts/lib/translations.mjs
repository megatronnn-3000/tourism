// "tour.goldenTriangle.alt" -> "tour_goldenTriangle_alt". No existing key
// contains an underscore, so this round-trips back to dots in the build script.
export const toFieldName = (key) => key.replace(/\./g, '_')
export const toKey = (fieldName) => fieldName.replace(/_/g, '.')
export const groupOf = (key) => key.split('.')[0]

export function assertRoundTrips(keys) {
  const offenders = keys.filter((key) => key.includes('_'))
  if (offenders.length) {
    throw new Error(
      `These keys contain an underscore and would not round-trip: ${offenders.join(', ')}. ` +
        'Rename them in src/translations.mjs or change the encoding in scripts/lib/translations.mjs.',
    )
  }
}
