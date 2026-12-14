export function getIndex(index: string | null, max: number): number {
  if (index == null) return 0
  let n = Number.parseInt(index, 10)
  if (!Number.isNaN(n) && n >= 1 && n <= max) return n - 1
  return 0
}

export function getIndexOrDefault(index: string | null, max: number, fallback: number): number {
  if (index != null) return getIndex(index, max)
  if (Number.isInteger(fallback) && fallback >= 0 && fallback < max) return fallback
  return 0
}
