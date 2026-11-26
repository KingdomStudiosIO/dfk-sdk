/**
 * The overworld and profession animations the SDK ships alongside the Casual stances.
 */
export const SHIPPED_HERO_ANIMATIONS = new Set([
  'GENERIC/Overworld-Walk',
  'GENERIC/Overworld-Talk',
  'GENERIC/Shout',
  'TRADE/Training',
  'TRADE/Fishing',
  'TRADE/Foraging',
  'TRADE/Gardening',
  'TRADE/Mining',
])

/**
 * The SDK ships the heroes' Casual stances (`WEAPONS/<set>/<set> Casual`) and the overworld and
 * profession animations above, not the combat animations of the game's rig export.
 */
export const isShippedHeroAnimation = name =>
  /^WEAPONS\/[^/]+\/[^/]+ Casual$/.test(name) || SHIPPED_HERO_ANIMATIONS.has(name)

/**
 * Drops every other animation from the text of the rig export's `skeleton.json`. Works on the text
 * (one animation per `    "NAME": {` ... `    }` block) so what's kept stays byte for byte.
 */
export function keepShippedHeroAnimations(text) {
  const lines = text.split('\n')
  const start = lines.indexOf('  "animations": {')
  if (start < 0) throw new Error('skeleton.json has no animations block')
  const out = lines.slice(0, start + 1)
  const kept = []
  let i = start + 1
  while (lines[i] !== '  }') {
    const open = lines[i].match(/^ {4}"(.+)": \{$/)
    if (!open) throw new Error(`Unexpected line ${i + 1} in skeleton.json animations: ${lines[i]}`)
    let end = i + 1
    while (!/^ {4}\},?$/.test(lines[end])) end++
    if (isShippedHeroAnimation(open[1])) kept.push(lines.slice(i, end + 1))
    i = end + 1
  }
  if (!kept.length) throw new Error('skeleton.json has none of the shipped animations')
  kept.forEach((block, k) => {
    block[block.length - 1] = k === kept.length - 1 ? '    }' : '    },'
    out.push(...block)
  })
  out.push(...lines.slice(i))
  return out.join('\n')
}
