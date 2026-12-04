import { describe, expect, it } from 'vitest'
import { decodeHeroFlags, getLevelRerollCost, getLevelResetCost } from '../src'

// Packs fields the way flag storage lays them out (see the client's parseHeroesV4FlagStorage).
const pack = ({ levelResets = 0, resetFrom = 0, rerollCost = 0, levelCarryover = 0, pj = false }) =>
  (BigInt(levelResets) << 59n) |
  (BigInt(resetFrom) << 52n) |
  (BigInt(rerollCost) << 36n) |
  (BigInt(levelCarryover) << 29n) |
  ((pj ? 1n : 0n) << 28n)

describe('hero flags', () => {
  it('decodes an empty word', () => {
    expect(decodeHeroFlags(0n)).toEqual({
      perilousJourneySurvivor: false,
      darkSummoned: false,
      darkSummonLevels: 0,
      levelResets: 0,
      resetFrom: 0,
      rerollCost: 0,
    })
  })

  it('decodes each field without bleeding into its neighbours', () => {
    const flags = decodeHeroFlags(pack({ levelResets: 255, resetFrom: 127, rerollCost: 65535, levelCarryover: 127, pj: true }))
    expect(flags).toEqual({
      perilousJourneySurvivor: true,
      darkSummoned: true,
      darkSummonLevels: 127,
      levelResets: 255,
      resetFrom: 127,
      rerollCost: 65535,
    })
    // Neighbouring stat/crystal bits set above and below must be ignored.
    const noisy = pack({ levelResets: 2, rerollCost: 6, levelCarryover: 3 }) | (0x3fn << 67n) | 0xfffffffn
    expect(decodeHeroFlags(noisy.toString())).toMatchObject({ levelResets: 2, rerollCost: 6, darkSummonLevels: 3, perilousJourneySurvivor: false })
  })

  it('computes the Divine Essence reroll cost like the Meditation Circle', () => {
    const flags = decodeHeroFlags(pack({ rerollCost: 0 }))
    expect(getLevelRerollCost({ level: 7, rarity: 'mythic', flags })).toBe(2) // base floor of 2
    expect(getLevelRerollCost({ level: 10, rarity: 'legendary', flags })).toBe(5.5) // every 5th level adds the rarity surcharge
    expect(getLevelRerollCost({ level: 10, rarity: 'common', flags: decodeHeroFlags(pack({ rerollCost: 6 })) })).toBe(6)
    expect(getLevelRerollCost({ level: 10, rarity: 'common' })).toBeUndefined()
  })

  it('computes the Greater Divine Essence reset cost', () => {
    expect(getLevelResetCost({ flags: decodeHeroFlags(0n) })).toBe(4)
    expect(getLevelResetCost({ flags: decodeHeroFlags(pack({ levelResets: 2 })) })).toBe(12)
    expect(getLevelResetCost({})).toBeUndefined()
  })
})
