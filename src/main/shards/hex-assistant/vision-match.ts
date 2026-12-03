export interface HexVisionAugment {
  id: number
  name: string
}

function normalizeTitle(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase()
}

function withinOneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  let j = 0
  let changes = 0

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++
      j++
      continue
    }

    if (++changes > 1) return false
    if (a.length >= b.length) i++
    if (a.length <= b.length) j++
  }

  return changes + a.length - i + b.length - j <= 1
}

// Missing, ambiguous or tooltip-like lines stay in their original slots as null.
export function createSlotMatcher(augments: readonly HexVisionAugment[]) {
  const byName = new Map<string, Set<number>>()

  for (const augment of augments) {
    const name = normalizeTitle(augment.name)
    if (!name) continue
    const ids = byName.get(name) ?? new Set<number>()
    ids.add(augment.id)
    byName.set(name, ids)
  }

  return (observations: readonly string[], compactLine = ''): number | null => {
    const names = new Set(observations.map(normalizeTitle).filter((s) => s && s.length <= 30))
    const matches = new Set<number>()
    for (const name of names) {
      for (const id of byName.get(name) ?? []) matches.add(id)
    }
    const compact = normalizeTitle(compactLine)
    if (compact.length >= 2 && compact.length <= 3) {
      for (const id of byName.get(compact) ?? []) matches.add(id)
    }
    // A complete catalog title outweighs a possible repair. Conflicting exact titles stay unknown.
    if (matches.size) return matches.size === 1 ? [...matches][0] : null

    for (const name of names) {
      if (name.length < 3) continue
      for (const [candidate, ids] of byName) {
        if (candidate.length < 4 || !withinOneEdit(candidate, name)) continue
        for (const id of ids) matches.add(id)
        if (matches.size > 1) return null
      }
    }
    return matches.size === 1 ? [...matches][0] : null
  }
}
