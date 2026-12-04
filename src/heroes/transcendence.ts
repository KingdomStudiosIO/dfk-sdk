import { utils, type BigNumber } from 'ethers'
import { TRANSCENDENCE_ABI } from '../abis'
import { requireContractAddress } from '../addresses'
import { getChain } from '../chains'
import type { ChainContext } from '../context'
import { multicall } from '../multicall'

type IdInput = bigint | string | number

/** A min–max range. Essence amounts are in whole units (the tokens have 18 decimals; `raw` keeps wei). */
export interface EssenceRange {
  min: number
  max: number
  raw: { min: bigint; max: bigint }
}

/**
 * What transcending a hero would yield right now, from the Divine Transcendence contract
 * (`getAllHeroRewardsRanges`), as shown in the game's transcendence screen.
 */
export interface HeroTranscendenceRewards {
  heroId: string
  divineEssence: EssenceRange
  greaterDivineEssence: EssenceRange
  /** The hero's current reward multiplier, as returned by the contract. */
  multiplier: number
  voidShards: { min: number; max: number }
  /** Chance of void shards, as returned by the contract. */
  voidShardChance: { min: number; max: number }
  /** Crystal amounts per crystal type, in the contract's order. */
  crystals: { min: number[]; max: number[] }
  /** Bonus essence (wei) from the hero's crystals, summoning stone and pet. */
  bonus: {
    crystalScore: { divineEssence: bigint; greaterDivineEssence: bigint }
    stoneScore: { divineEssence: bigint; greaterDivineEssence: bigint }
    petScore: { divineEssence: bigint; greaterDivineEssence: bigint }
  }
}

const iface = new utils.Interface(TRANSCENDENCE_ABI as any)
const big = (v: BigNumber) => BigInt(v.toString())
const range = (min: BigNumber, max: BigNumber): EssenceRange => ({
  min: Number(utils.formatEther(min)),
  max: Number(utils.formatEther(max)),
  raw: { min: big(min), max: big(max) },
})

/**
 * Divine Essence / Greater Divine Essence (and void shard, crystal) ranges for transcending each
 * hero. Heroes the contract can't price (unknown ids, or a chain without transcendence) are left
 * out of the map.
 */
export async function getTranscendenceRewards(
  ctx: ChainContext,
  heroIds: readonly IdInput[]
): Promise<Map<string, HeroTranscendenceRewards>> {
  const out = new Map<string, HeroTranscendenceRewards>()
  if (heroIds.length === 0 || getChain(ctx.chainId).heroes === 'metis') return out
  const ids = [...new Set(heroIds.map(id => id.toString()))]
  // Transcendence is a facet of the hero core diamond.
  const target = requireContractAddress('heroCore', ctx.chainId)
  const results = await multicall<any>(
    ctx.provider,
    ctx.chainId,
    ids.map(id => ({ target, iface, method: 'getAllHeroRewardsRanges', args: [id] })),
    { batchSize: 50 }
  )
  results.forEach((r, i) => {
    if (!r.success) return
    const v = r.value
    out.set(ids[i], {
      heroId: ids[i],
      divineEssence: range(v.amountDEMin, v.amountDEMax),
      greaterDivineEssence: range(v.amountGDEMin, v.amountGDEMax),
      multiplier: Number(v.currentMultiplier),
      voidShards: { min: Number(v.amountVSMin), max: Number(v.amountVSMax) },
      voidShardChance: { min: Number(v.chanceVSMin), max: Number(v.chanceVSMax) },
      crystals: { min: v.crystalsMin.map(Number), max: v.crystalsMax.map(Number) },
      bonus: {
        crystalScore: { divineEssence: big(v.bonusAmounts.crystalScoreDE), greaterDivineEssence: big(v.bonusAmounts.crystalScoreGDE) },
        stoneScore: { divineEssence: big(v.bonusAmounts.stoneScoreDE), greaterDivineEssence: big(v.bonusAmounts.stoneScoreGDE) },
        petScore: { divineEssence: big(v.bonusAmounts.petScoreDE), greaterDivineEssence: big(v.bonusAmounts.petScoreGDE) },
      },
    })
  })
  return out
}
