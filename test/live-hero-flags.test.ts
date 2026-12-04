/**
 * Live checks for hero flags (Perilous Journey / dark summon badges, Meditation Circle counters)
 * and transcendence rewards. Hits real RPCs.
 *   DFK_LIVE=1 DFK_LIVE_CHAIN=53935 npx vitest run test/live-hero-flags.test.ts
 */
import { describe, expect, it } from 'vitest'
import { ChainId, createDFKClient, getContractAddress, getLevelRerollCost, getLevelResetCost } from '../src'

const live = process.env.DFK_LIVE ? describe : describe.skip
const CHAIN = Number(process.env.DFK_LIVE_CHAIN ?? ChainId.KAIA_MAINNET)
// Start of the id range to scan: the realm's first heroes, or migrated Serendale ones on C-Chain.
const FIRST_ID: Record<number, bigint> = {
  [ChainId.DFK_MAINNET]: 1000000000001n,
  [ChainId.KAIA_MAINNET]: 2000000000001n,
  [ChainId.AVALANCHE_MAINNET]: 1n,
}
// Keep under ~30: larger `getHeroV3` batches can exceed public RPCs' eth_call gas cap.
const SCAN = Number(process.env.DFK_LIVE_SCAN ?? 30)

live(`live hero flags: chain ${CHAIN}`, () => {
  const dfk = createDFKClient({ chainId: CHAIN, rpcUrl: process.env.DFK_LIVE_RPC })
  const start = BigInt(process.env.DFK_LIVE_HERO ?? FIRST_ID[CHAIN] ?? 1n)
  const ids = Array.from({ length: SCAN }, (_, i) => (start + BigInt(i)).toString())

  it('reads flags for every hero', async ({ skip }) => {
    if (!getContractAddress('flagStorage', CHAIN)) skip()
    const heroes = await dfk.heroes.getMany(ids)
    expect(heroes.length).toBeGreaterThan(0)
    // Includes heroes that still need a gene reroll, which the bulk getter rejects.
    const missing = heroes.filter(h => !h.flags).map(h => h.id)
    expect(missing).toEqual([])
    const count = (f: (h: (typeof heroes)[number]) => boolean) => heroes.filter(f).length
    console.log(
      `${heroes.length} heroes: pj ${count(h => h.flags!.perilousJourneySurvivor)}, dark summoned ${count(h => h.flags!.darkSummoned)},`,
      `reset ${count(h => h.flags!.levelResets > 0)}, rerollCost>0 ${count(h => h.flags!.rerollCost > 0)}`
    )
    for (const h of heroes.filter(h => h.flags!.perilousJourneySurvivor || h.flags!.darkSummoned || h.flags!.levelResets).slice(0, 5)) {
      console.log(' ', h.id, h.rarity, `lvl ${h.level}`, JSON.stringify(h.flags), `DE ${getLevelRerollCost(h)} GDE ${getLevelResetCost(h)}`)
    }
    for (const h of heroes.filter(h => h.flags)) {
      expect(getLevelRerollCost(h)).toBeGreaterThanOrEqual(2)
      expect(getLevelResetCost(h)).toBeGreaterThanOrEqual(4)
    }
  }, 120_000)

  it('reads transcendence rewards', async () => {
    const sample = ids.slice(0, 20)
    const rewards = await dfk.heroes.transcendenceRewards(sample)
    console.log(`transcendence: ${rewards.size}/${sample.length}`)
    for (const r of [...rewards.values()].slice(0, 3)) {
      console.log(' ', r.heroId, `DE ${r.divineEssence.min}–${r.divineEssence.max}`, `GDE ${r.greaterDivineEssence.min}–${r.greaterDivineEssence.max}`, `x${r.multiplier}`)
    }
    expect(rewards.size).toBeGreaterThan(0)
    for (const r of rewards.values()) {
      expect(r.divineEssence.max).toBeGreaterThanOrEqual(r.divineEssence.min)
      expect(r.greaterDivineEssence.max).toBeGreaterThanOrEqual(r.greaterDivineEssence.min)
    }
  }, 120_000)
})
