/**
 * Hits Metis mainnet. Run with: DFK_LIVE=1 npx vitest run test/live-tournaments.test.ts
 */
import { describe, expect, it } from 'vitest'
import { ChainId, createDFKClient } from '../src'

const live = process.env.DFK_LIVE ? describe : describe.skip

// A finished tournament (3 rounds, 6 entrants) whose state hadn't been cleared as of 2026-12.
const TOURNAMENT = 2315

live('live: Metis tournaments', () => {
  const dfk = createDFKClient({ chainId: ChainId.METIS_MAINNET, rpcUrl: process.env.DFK_LIVE_RPC })

  it('rebuilds a tournament from logs, agreeing with contract state and lifetime stats', async () => {
    const [t] = await dfk.tournaments.history({ tournamentIds: [TOURNAMENT] })
    expect(t.id).toBe(String(TOURNAMENT))
    expect(t.status).toBe('completed')
    expect(t.info?.rounds).toBe(3)
    expect(t.entrants.length).toBe(6)
    expect(t.entrants.every(e => e.heroIds.length > 0)).toBe(true)
    expect(t.bouts.every(b => b.round !== undefined)).toBe(true)
    // The champion won the last bout.
    expect(t.bouts.at(-1)?.winner).toBe(t.champion?.address)

    const stats = await dfk.tournaments.playerStats(t.champion!.address)
    expect(stats.won).toBeGreaterThan(0)
    expect(stats.boutsWon).toBeLessThanOrEqual(stats.boutsPlayed)

    const state = await dfk.tournaments.get(TOURNAMENT)
    if (state) {
      expect(state.rounds).toBe(3)
      const players = await dfk.tournaments.players(TOURNAMENT)
      expect(players.find(p => p.won)?.address).toBe(t.champion?.address)
    }
    console.log(`#${t.id}: ${t.entrants.length} entrants, ${t.bouts.length} bouts, champion ${t.champion?.address}`, stats)
  }, 120_000)

  it('returns null for tournaments the contract has cleared', async () => {
    expect(await dfk.tournaments.get(1000)).toBeNull()
  }, 30_000)

  it('finds tournaments by player', async () => {
    const [t] = await dfk.tournaments.history({ tournamentIds: [TOURNAMENT] })
    const champion = t.champion!.address
    const head = await dfk.provider.getBlockNumber()
    // The last ~4 months cover this tournament.
    const mine = await dfk.tournaments.history({ player: champion, fromBlock: t.createdBlock! - 1, toBlock: head })
    expect(mine.map(r => r.id)).toContain(String(TOURNAMENT))
    expect(mine.every(r => r.entrants.some(e => e.address.toLowerCase() === champion.toLowerCase()))).toBe(true)
  }, 180_000)
})
