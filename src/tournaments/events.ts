import { utils, type providers } from 'ethers'
import { TOURNAMENT_ABI } from '../abis'
import { requireContractAddress } from '../addresses'
import type { ChainContext } from '../context'
import { parseTournamentEntrySettings, parseTournamentInfo } from './parse'
import { TOURNAMENT_REWARD_TYPES, type TournamentEvent, type TournamentEventType } from './types'

export const tournamentIface = new utils.Interface(TOURNAMENT_ABI as any)

/** First tournament creation on each chain; scans start here unless told otherwise. */
export const TOURNAMENTS_FROM_BLOCK: Partial<Record<number, number>> = {
  1088: 19_794_902,
}

const EVENT_NAMES: Record<TournamentEventType, readonly string[]> = {
  created: ['TournamentCreated', 'TournamentCreatedV2'],
  canceled: ['TournamentCanceled'],
  entered: ['TournamentEntered'],
  heroesAssigned: ['TournamentHeroesAssigned'],
  boutResult: ['TournamentResultsUpdated'],
  invalidResult: ['TournamentInvalidResultsReported'],
  playerLost: ['PlayerLostTournament'],
  playerWon: ['PlayerWonTournament'],
  rewardClaimed: ['TournamentRewardClaimed'],
  xpEarned: ['TournamentXpEarned'],
  fullyCompleted: ['TournamentFullyCompleted'],
}
export const TOURNAMENT_EVENT_TYPES = Object.keys(EVENT_NAMES) as TournamentEventType[]

export interface TournamentEventQuery {
  /** Defaults to the chain's first tournament block (`TOURNAMENTS_FROM_BLOCK`). */
  fromBlock?: number
  /** Defaults to the latest block. */
  toBlock?: number
  types?: readonly TournamentEventType[]
  /** Only these tournaments. Filtered by the RPC, so narrow queries are cheap. */
  tournamentIds?: readonly (string | number | bigint)[]
  /**
   * Blocks per `eth_getLogs` request. Defaults to 250,000; a span the RPC rejects is split in
   * half and retried, so this only needs lowering for RPCs that time out instead of erroring.
   */
  blockRange?: number
  /** Look up block timestamps for each event (one extra request per distinct block). */
  timestamps?: boolean
  /** Called after each span is fetched, for progress on long scans. */
  onProgress?: (scannedToBlock: number, toBlock: number) => void
}

const DEFAULT_RANGE = 250_000
const MIN_RANGE = 1_000
const CONCURRENCY = 4
// Keeps OR-ed topic lists to a size public RPCs accept.
const IDS_PER_QUERY = 100

/**
 * Reads tournament activity from the PVP diamond's logs: creations, entries, bout results,
 * champions, reward claims and XP. This is the only source for finished tournaments, because
 * the contract deletes a tournament's state once every entrant has claimed.
 *
 * ```ts
 * const results = await dfk.tournaments.events({ types: ['boutResult'], tournamentIds: [2315] })
 * ```
 */
export async function getTournamentEvents(ctx: ChainContext, query: TournamentEventQuery = {}): Promise<TournamentEvent[]> {
  const address = requireContractAddress('pvpCore', ctx.chainId)
  const fromBlock = query.fromBlock ?? TOURNAMENTS_FROM_BLOCK[ctx.chainId]
  if (fromBlock === undefined) throw new Error(`Pass fromBlock: no known tournament start block for chain ${ctx.chainId}`)
  const toBlock = query.toBlock ?? (await ctx.provider.getBlockNumber())
  const types = query.types ?? TOURNAMENT_EVENT_TYPES
  const eventTopics = types.flatMap(t => EVENT_NAMES[t].map(name => tournamentIface.getEventTopic(name)))
  const idTopicSets = query.tournamentIds
    ? chunk(
        [...new Set(query.tournamentIds.map(id => utils.hexZeroPad(utils.hexlify(BigInt(id.toString())), 32)))],
        IDS_PER_QUERY
      )
    : [null]
  if (idTopicSets.length === 0) return []

  const logs: providers.Log[] = []
  for (const ids of idTopicSets) {
    const topics = ids ? [eventTopics, ids] : [eventTopics]
    logs.push(...(await getLogsSplitting(ctx.provider, { address, topics }, fromBlock, toBlock, query)))
  }

  const events = logs.map(parseTournamentLog).filter((e): e is TournamentEvent => e !== null)
  events.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex)
  if (query.timestamps) await addTimestamps(ctx.provider, events)
  return events
}

/** Decodes one tournament log; returns null for unrelated events. */
export function parseTournamentLog(log: providers.Log): TournamentEvent | null {
  let parsed: utils.LogDescription
  try {
    parsed = tournamentIface.parseLog(log)
  } catch {
    return null
  }
  const a = parsed.args
  const base = {
    tournamentId: a.tournamentId.toString(),
    blockNumber: log.blockNumber,
    transactionHash: log.transactionHash,
    logIndex: log.logIndex,
  }
  switch (parsed.name) {
    case 'TournamentCreated':
    case 'TournamentCreatedV2':
      return {
        ...base,
        type: 'created',
        info: parseTournamentInfo(base.tournamentId, a.tournament),
        entrySettings: parseTournamentEntrySettings(a.entrySettings),
      }
    case 'TournamentCanceled':
      return { ...base, type: 'canceled', entrants: Number(a.entries), requiredEntrants: Number(a.requiredEntries) }
    case 'TournamentEntered':
      return { ...base, type: 'entered', playerId: Number(a.playerId), player: a.player, packedPotions: BigInt(a.potions.toString()) }
    case 'TournamentHeroesAssigned':
      return {
        ...base,
        type: 'heroesAssigned',
        playerId: Number(a.playerId),
        player: a.player,
        heroIds: a.heroIds.map((h: any) => h.toString()),
      }
    case 'TournamentResultsUpdated':
      return {
        ...base,
        type: 'boutResult',
        boutId: Number(a.boutId),
        playerA: a.playerA,
        playerB: a.playerB,
        winner: a.winner,
        winnerPlayerId: Number(a.winnerPlayerId),
        playerAPotionsUsed: Number(a.playerAUsedPotions),
        playerBPotionsUsed: Number(a.playerBUsedPotions),
      }
    case 'TournamentInvalidResultsReported':
      return { ...base, type: 'invalidResult', boutId: Number(a.boutId) }
    case 'PlayerLostTournament':
      return { ...base, type: 'playerLost', playerId: Number(a.playerId), player: a.player }
    case 'PlayerWonTournament':
      return { ...base, type: 'playerWon', playerId: Number(a.playerId), player: a.player }
    case 'TournamentRewardClaimed':
      return {
        ...base,
        type: 'rewardClaimed',
        player: a.player,
        token: a.tokenAddress,
        rewardType: TOURNAMENT_REWARD_TYPES[Number(a.rewardType)] ?? 'none',
        tokenId: a.tokenId.toString(),
        amount: BigInt(a.amount.toString()),
      }
    case 'TournamentXpEarned':
      return { ...base, type: 'xpEarned', heroId: a.heroId.toString(), xp: Number(a.xpEarned) }
    case 'TournamentFullyCompleted':
      return { ...base, type: 'fullyCompleted' }
    default:
      return null
  }
}

async function getLogsSplitting(
  provider: providers.Provider,
  filter: { address: string; topics: (string | string[] | null)[] },
  fromBlock: number,
  toBlock: number,
  { blockRange = DEFAULT_RANGE, onProgress }: Pick<TournamentEventQuery, 'blockRange' | 'onProgress'>
): Promise<providers.Log[]> {
  const fetchSpan = async (from: number, to: number): Promise<providers.Log[]> => {
    try {
      return await provider.getLogs({ ...filter, fromBlock: from, toBlock: to })
    } catch (err) {
      if (to - from + 1 <= MIN_RANGE) throw err
      const mid = Math.floor((from + to) / 2)
      return [...(await fetchSpan(from, mid)), ...(await fetchSpan(mid + 1, to))]
    }
  }
  const spans: [number, number][] = []
  for (let from = Math.max(0, fromBlock); from <= toBlock; from += blockRange) spans.push([from, Math.min(toBlock, from + blockRange - 1)])

  const logs: providers.Log[] = []
  for (let i = 0; i < spans.length; i += CONCURRENCY) {
    const batch = spans.slice(i, i + CONCURRENCY)
    ;(await Promise.all(batch.map(([from, to]) => fetchSpan(from, to)))).forEach(l => logs.push(...l))
    onProgress?.(batch[batch.length - 1][1], toBlock)
  }
  return logs
}

async function addTimestamps(provider: providers.Provider, events: TournamentEvent[]) {
  const times = new Map<number, Date>()
  for (const blocks of chunk([...new Set(events.map(e => e.blockNumber))], 10)) {
    const fetched = await Promise.all(blocks.map(b => provider.getBlock(b)))
    fetched.forEach((b, j) => times.set(blocks[j], new Date(b.timestamp * 1000)))
  }
  events.forEach(e => (e.timestamp = times.get(e.blockNumber)))
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
