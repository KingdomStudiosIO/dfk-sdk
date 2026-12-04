import type { ChainContext } from '../context'
import { getTournamentEvents, type TournamentEventQuery } from './events'
import { getRoundOfBout } from './parse'
import type { TournamentEntrant, TournamentEvent, TournamentFormat, TournamentInfo, TournamentRecord } from './types'

export interface TournamentHistoryQuery extends Omit<TournamentEventQuery, 'types' | 'timestamps'> {
  /** Only tournaments this address entered. Costs one extra scan of entry events. */
  player?: string
}

/** The events a record is built from; XP and invalid-result events aren't needed. */
const HISTORY_TYPES = ['created', 'canceled', 'entered', 'heroesAssigned', 'boutResult', 'playerWon', 'rewardClaimed'] as const

/**
 * Rebuilds tournaments from their event logs: format and entry rules, entrants and their heroes,
 * every bout, the champion and claimed rewards. Ordered by tournament id.
 *
 * A full scan of Metis covers a few million blocks, so for repeated use cache the result or
 * narrow it with `tournamentIds`, `player` or a block range.
 *
 * ```ts
 * const [t] = await dfk.tournaments.history({ tournamentIds: [2315] })
 * console.log(t.champion?.address, t.bouts.length)
 * ```
 */
export async function getTournamentHistory(ctx: ChainContext, query: TournamentHistoryQuery = {}): Promise<TournamentRecord[]> {
  const { player, ...rest } = query
  let tournamentIds = rest.tournamentIds
  if (player) {
    const entries = await getTournamentEvents(ctx, { ...rest, types: ['entered'] })
    const entered = entries.filter(e => e.type === 'entered' && sameAddress(e.player, player)).map(e => e.tournamentId)
    tournamentIds = tournamentIds ? tournamentIds.filter(id => entered.includes(id.toString())) : entered
    if (tournamentIds.length === 0) return []
  }
  const events = await getTournamentEvents(ctx, { ...rest, tournamentIds, types: HISTORY_TYPES })
  return buildTournamentRecords(events)
}

/**
 * Folds decoded events (in log order) into one record per tournament. Like the game, a tournament
 * whose start time has passed (as of `now`) without enough entrants counts as canceled even if
 * no cancel event was emitted.
 */
export function buildTournamentRecords(events: readonly TournamentEvent[], now: Date = new Date()): TournamentRecord[] {
  const records = new Map<string, TournamentRecord & { canceled?: boolean }>()
  const entrantsById = new Map<string, Map<number, TournamentEntrant>>()
  const get = (id: string) => {
    let r = records.get(id)
    if (!r) {
      r = { id, status: 'scheduled', entrants: [], bouts: [], rewardsClaimed: [] }
      records.set(id, r)
      entrantsById.set(id, new Map())
    }
    return r
  }
  const entrant = (id: string, playerId: number, address: string) => {
    const map = entrantsById.get(id)!
    let e = map.get(playerId)
    if (!e) map.set(playerId, (e = { playerId, address, heroIds: [] }))
    return e
  }

  for (const ev of events) {
    const r = get(ev.tournamentId)
    switch (ev.type) {
      case 'created':
        // Re-emitted when a start time moves; the latest wins.
        r.info = withoutProgress(ev.info)
        r.entrySettings = ev.entrySettings
        r.createdBlock ??= ev.blockNumber
        break
      case 'canceled':
        r.canceled = true
        break
      case 'entered':
        entrant(ev.tournamentId, ev.playerId, ev.player)
        break
      case 'heroesAssigned':
        entrant(ev.tournamentId, ev.playerId, ev.player).heroIds = ev.heroIds
        break
      case 'boutResult':
        r.bouts.push({
          boutId: ev.boutId,
          round: r.info ? getRoundOfBout(ev.boutId, r.info.rounds) : undefined,
          playerA: ev.playerA,
          playerB: ev.playerB,
          winner: ev.winner,
          winnerPlayerId: ev.winnerPlayerId,
          playerAPotionsUsed: ev.playerAPotionsUsed,
          playerBPotionsUsed: ev.playerBPotionsUsed,
          blockNumber: ev.blockNumber,
        })
        break
      case 'playerWon':
        r.champion = { address: ev.player, playerId: ev.playerId }
        r.completedBlock = ev.blockNumber
        break
      case 'rewardClaimed':
        r.rewardsClaimed.push({ player: ev.player, token: ev.token, rewardType: ev.rewardType, tokenId: ev.tokenId, amount: ev.amount })
        break
    }
  }

  return [...records.values()]
    .map(({ canceled, ...r }) => {
      r.entrants = [...entrantsById.get(r.id)!.values()].sort((a, b) => a.playerId - b.playerId)
      for (const bout of r.bouts) {
        const loser = sameAddress(bout.winner, bout.playerA) ? bout.playerB : bout.playerA
        const e = r.entrants.find(x => sameAddress(x.address, loser))
        if (e && bout.round !== undefined) e.eliminatedInRound = bout.round
      }
      const underfilled =
        r.info !== undefined && r.bouts.length === 0 && r.info.startTime <= now && r.entrants.length < 2 ** (r.info.rounds - 1)
      r.status = canceled || underfilled ? 'canceled' : r.champion ? 'completed' : r.bouts.length > 0 ? 'inProgress' : 'scheduled'
      return r
    })
    .sort((a, b) => Number(BigInt(a.id) - BigInt(b.id)))
}

function withoutProgress(info: TournamentInfo): TournamentFormat {
  const { state, entrants, entrantsClaimed, currentRound, remainingBoutsInRound, ...format } = info
  return format
}

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
