// The operator-approved dependent size range, not a Cartesian style × size product.
export function isDrop01Combination(combo: Record<string, string>): boolean {
  const style = Object.entries(combo).find(([name]) => /^(style|độ tuổi|age)$/i.test(name))?.[1]
  const size = Object.entries(combo).find(([name]) => /^(size|kích cỡ)$/i.test(name))?.[1]
  return !style || !size || !/^(Youth|Trẻ em)$/i.test(style) || ['S', 'M', 'L'].includes(size)
}
