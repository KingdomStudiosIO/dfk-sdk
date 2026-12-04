import { constants, Contract } from 'ethers'
import { TOURNAMENT_ABI } from '../abis'
import { requireContractAddress } from '../addresses'
import type { ChainContext } from '../context'
import { multicall } from '../multicall'
import { tournamentIface } from './events'
import { parsePlayerTournamentStats, parseTournamentEntrySettings, parseTournamentInfo, parseTournamentPlayer } from './parse'
import type { PlayerTournamentStats, TournamentEntrySettings, TournamentInfo, TournamentPlayer } from './types'

type IdInput = bigint | string | number

function tournaments(ctx: ChainContext) {
  return new Contract(requireContractAddress('pvpCore', ctx.chainId), TOURNAMENT_ABI as any, ctx.provider)
}

/**
 * A tournament's current state, with the state worked out from the clock (entries opening,
 * rounds starting, too few entrants) as the game shows it. Returns null once every entrant has
 * claimed, because the contract deletes finished tournaments; use `getTournamentHistory` for those.
 */
export async function getTournament(
  ctx: ChainContext,
  id: IdInput
): Promise<(TournamentInfo & { entrySettings: TournamentEntrySettings }) | null> {
  const c = tournaments(ctx)
  const [raw, settings] = await Promise.all([c.getUpToDateTournament(id.toString()), c.getTournamentEntrySettings(id.toString())])
  if (raw.rounds.isZero()) return null
  return { ...parseTournamentInfo(id, raw), entrySettings: parseTournamentEntrySettings(settings) }
}

/** Ids of tournaments that haven't completed: scheduled, taking entries or underway. */
export async function getActiveTournamentIds(ctx: ChainContext): Promise<string[]> {
  const ids: { toString(): string }[] = await tournaments(ctx).getActiveTournamentIds()
  return ids.map(String)
}

/** Entrants of a tournament that hasn't been cleared yet, with their heroes and progress. */
export async function getTournamentPlayers(ctx: ChainContext, id: IdInput): Promise<TournamentPlayer[]> {
  const c = tournaments(ctx)
  const raw = await c.getTournament(id.toString())
  const count = Number(raw.entrants)
  if (count === 0) return []
  const target = c.address
  const playerIds = Array.from({ length: count }, (_, i) => i + 1)
  const [data, heroes] = await Promise.all([
    multicall(ctx.provider, ctx.chainId, playerIds.map(p => ({ target, iface: tournamentIface, method: 'getTournamentPlayerData', args: [id.toString(), p] }))),
    multicall(ctx.provider, ctx.chainId, playerIds.map(p => ({ target, iface: tournamentIface, method: 'getPlayerHeroIds', args: [id.toString(), p] }))),
  ])
  return playerIds
    .map((p, i) => (data[i].success ? parseTournamentPlayer(p, data[i].value, heroes[i].success ? heroes[i].value : []) : null))
    .filter((p): p is TournamentPlayer => p !== null && p.address !== constants.AddressZero)
}

/** Lifetime tournament stats for an address. One call, and kept after tournaments are cleared. */
export async function getPlayerTournamentStats(ctx: ChainContext, player: string): Promise<PlayerTournamentStats> {
  return parsePlayerTournamentStats(await tournaments(ctx).getPlayerProfileData(player))
}
