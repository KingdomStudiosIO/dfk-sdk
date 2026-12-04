import type { Rarity } from './constants'

/**
 * Per-hero state the game keeps in its flag storage contract rather than the hero struct:
 * the Perilous Journey and dark summon badges and the Meditation Circle's level reroll/reset
 * counters. Decoded from `getHeroesV4FlagStorage`, as the game client does.
 */
export interface HeroFlags {
  /** Survived the Perilous Journey (the survivor badge on the card). */
  perilousJourneySurvivor: boolean
  /** Dark summoned: the hero carries levels over from the heroes sacrificed to summon it. */
  darkSummoned: boolean
  /** Levels carried over by dark summoning, still to be claimed at the Meditation Circle. */
  darkSummonLevels: number
  /** Times the hero's level has been reset at the Meditation Circle. */
  levelResets: number
  /** The level the hero was last reset from (0 if never reset). */
  resetFrom: number
  /** Base Divine Essence cost of the next level reroll, as stored (see `getLevelRerollCost`). */
  rerollCost: number
}

const bits = (packed: bigint, shift: bigint, width: bigint) => Number((packed >> shift) & ((1n << width) - 1n))

/** Decodes one `getHeroesV4FlagStorage` word. */
export function decodeHeroFlags(packed: bigint | string | { toString(): string }): HeroFlags {
  const p = BigInt(packed.toString())
  const levelCarryover = bits(p, 29n, 7n)
  return {
    perilousJourneySurvivor: bits(p, 28n, 1n) === 1,
    darkSummoned: levelCarryover > 0,
    darkSummonLevels: levelCarryover,
    levelResets: bits(p, 59n, 8n),
    resetFrom: bits(p, 52n, 7n),
    rerollCost: bits(p, 36n, 16n),
  }
}

/** Extra Divine Essence a level reroll costs on every fifth level, by rarity. */
export const LEVEL_REROLL_RARITY_COST: Record<Rarity, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  legendary: 3.5,
  mythic: 5,
}

/**
 * Divine Essence needed to reroll the hero's latest level-up at the Meditation Circle:
 * the stored base cost (at least 2), plus a rarity surcharge when the level is a multiple of 5.
 * Returns `undefined` when the hero has no `flags` (Metis, or flag storage couldn't be read).
 */
export function getLevelRerollCost(hero: { level: number; rarity: Rarity; flags?: HeroFlags }): number | undefined {
  if (!hero.flags) return undefined
  const base = Math.max(hero.flags.rerollCost || 2, 2)
  return base + (hero.level % 5 === 0 ? LEVEL_REROLL_RARITY_COST[hero.rarity] : 0)
}

/**
 * Greater Divine Essence needed to reset the hero's level at the Meditation Circle:
 * 4 per reset, growing with each previous reset. `undefined` without `flags`.
 */
export function getLevelResetCost(hero: { flags?: HeroFlags }): number | undefined {
  if (!hero.flags) return undefined
  return (hero.flags.levelResets + 1) * 4
}
