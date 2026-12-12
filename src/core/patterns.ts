/** Sensitive-data patterns used by auto-detect. Regexes propose, validators confirm. */

export type PatternKind = 'email' | 'phone' | 'ssn' | 'card' | 'custom'

export interface Pattern {
  kind: PatternKind
  label: string
  regex: RegExp
  validate?: (match: string) => boolean
}

export function luhnValid(value: string): boolean {
  const digits = value.replace(/\D/g, '')
  if (digits.length < 12 || digits.length > 19) return false
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

export function ssnValid(value: string): boolean {
  const d = value.replace(/\D/g, '')
  if (d.length !== 9) return false
  const area = Number(d.slice(0, 3))
  return area !== 0 && area !== 666 && area < 900 && d.slice(3, 5) !== '00' && d.slice(5) !== '0000'
}

export const BUILT_IN: Pattern[] = [
  {
    kind: 'email',
    label: 'Email addresses',
    regex: /(?<![\w.@])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}(?![\w@])/g,
  },
  {
    kind: 'phone',
    label: 'Phone numbers',
    // +country code optional, then 7 to 14 digits with common separators.
    // Not glued to other digit groups, so a fragment of a longer number isn't read as a phone.
    regex: /(?<![\w+]|\d[\s.-])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]?\d{3,4}(?!\w|[\s.-]\d)/g,
    validate: (m) => {
      const n = m.replace(/\D/g, '').length
      return n >= 10 && n <= 15
    },
  },
  {
    kind: 'ssn',
    label: 'Social Security numbers',
    regex: /(?<!\d)\d{3}[- ]\d{2}[- ]\d{4}(?!\d)/g,
    validate: ssnValid,
  },
  {
    kind: 'card',
    label: 'Card numbers',
    regex: /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,
    validate: luhnValid,
  },
]

export function customPattern(term: string): Pattern | null {
  const trimmed = term.trim()
  if (!trimmed) return null
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')
  return { kind: 'custom', label: `"${trimmed}"`, regex: new RegExp(escaped, 'gi') }
}

export interface Match {
  kind: PatternKind
  start: number
  end: number
  text: string
}

/** All non-overlapping matches, earliest first. Longer matches win ties. */
export function findMatches(text: string, patterns: Pattern[]): Match[] {
  const all: Match[] = []
  for (const p of patterns) {
    p.regex.lastIndex = 0
    for (const m of text.matchAll(p.regex)) {
      if (p.validate && !p.validate(m[0])) continue
      all.push({ kind: p.kind, start: m.index!, end: m.index! + m[0].length, text: m[0] })
    }
  }
  all.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start))
  const out: Match[] = []
  for (const m of all) {
    if (!out.some((o) => m.start < o.end && o.start < m.end)) out.push(m)
  }
  return out
}
