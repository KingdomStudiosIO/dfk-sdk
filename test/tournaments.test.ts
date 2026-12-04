import { describe, expect, it } from 'vitest'
import { buildTournamentRecords, getRoundOfBout, parseTournamentLog, tournamentIface, type TournamentEvent } from '../src'

const A = '0x00000000000000000000000000000000000000aa'
const B = '0x00000000000000000000000000000000000000bb'
const C = '0x00000000000000000000000000000000000000cc'
const D = '0x00000000000000000000000000000000000000dd'

let logIndex = 0
function log(name: string, args: unknown[], blockNumber = 100) {
  const { data, topics } = tournamentIface.encodeEventLog(tournamentIface.getEvent(name), args)
  return { data, topics, blockNumber, logIndex: logIndex++, transactionHash: '0x' + '11'.repeat(32) } as any
}
const parse = (name: string, args: unknown[], block?: number) => parseTournamentLog(log(name, args, block)) as TournamentEvent

// Field order of TournamentV2 / TournamentEntrySettingsV2 as encoded by the contract.
const tournamentV2 = (rounds: number, state = 1) => [
  1774130400, rounds, 20, 300, 10, 120, 0, 4, 1, 1, 0, 0, 100, 50, 100, 0, 0, 1, state, false, false, true,
]
const settingsV2 = () => [5, 18, 1774126800, ...Array(22).fill(0), ...Array(11).fill(false)]

describe('getRoundOfBout', () => {
  it('numbers round 1 first, halving each round', () => {
    // 3 rounds: bouts 1-4 round 1, 5-6 round 2, 7 the final.
    expect([1, 4, 5, 6, 7].map(b => getRoundOfBout(b, 3))).toEqual([1, 1, 2, 2, 3])
    expect(getRoundOfBout(8, 3)).toBeUndefined()
  })
})

describe('parseTournamentLog', () => {
  it('decodes a V2 creation with entry settings', () => {
    const e = parse('TournamentCreatedV2', [2315, tournamentV2(3), settingsV2()])
    expect(e.type).toBe('created')
    if (e.type !== 'created') return
    expect(e.tournamentId).toBe('2315')
    expect(e.info).toMatchObject({ rounds: 3, bestOf: 1, type: 'singleElimination', state: 'created', hosted: true, winXp: 100 })
    expect(e.info.startTime.toISOString()).toBe('2026-03-21T22:00:00.000Z')
    expect(e.entrySettings.entryFee).toBe(5n * 10n ** 18n)
  })

  it('decodes V1 creations, which lack the newer fields', () => {
    const v1 = [1741449600, 4, 25, 0, 30, 0, 0, 4, 0, 12, 11, 0, 0, 0, 4, 0, 1, 6, false, false]
    const e = parse('TournamentCreated', [27, v1, [...Array(22).fill(0), ...Array(10).fill(false)]])
    if (e.type !== 'created') throw new Error(e.type)
    expect(e.info).toMatchObject({ rounds: 4, entrants: 12, state: 'completed', suddenDeathMode: 0, hosted: false })
    expect(e.entrySettings.maxTraitTier).toBe(0)
  })

  it('ignores logs from other facets', () => {
    expect(parseTournamentLog({ topics: ['0x' + '00'.repeat(32)], data: '0x' } as any)).toBeNull()
  })
})

describe('buildTournamentRecords', () => {
  it('rebuilds a 2-round tournament: entrants, bouts, rounds, eliminations and champion', () => {
    const events: TournamentEvent[] = [
      parse('TournamentCreatedV2', [7, tournamentV2(2), settingsV2()], 1),
      // A moved start time re-emits creation; the latest wins.
      parse('TournamentCreatedV2', [7, [1774200000, ...tournamentV2(2).slice(1)], settingsV2()], 2),
      ...[A, B, C, D].flatMap((p, i) => [
        parse('TournamentEntered', [7, i + 1, p, 0], 3),
        parse('TournamentHeroesAssigned', [7, p, i + 1, [100 + i, 200 + i, 300 + i]], 3),
      ]),
      parse('TournamentResultsUpdated', [7, 1, A, B, A, 1, 2, 0], 4),
      parse('TournamentResultsUpdated', [7, 2, C, D, D, 4, 1, 1], 4),
      parse('TournamentResultsUpdated', [7, 3, A, D, D, 4, 0, 3], 5),
      parse('PlayerWonTournament', [7, D, 4], 5),
      parse('TournamentRewardClaimed', [7, D, C, 1, 0, 1000], 6),
    ]
    const [t] = buildTournamentRecords(events)
    expect(t.status).toBe('completed')
    expect(t.info?.startTime.getTime()).toBe(1774200000 * 1000)
    // Creation-time progress (state, entrants…) would be stale, so records leave it out.
    expect(t.info).not.toHaveProperty('state')
    expect(t.info).not.toHaveProperty('entrants')
    expect(t.createdBlock).toBe(1)
    expect(t.completedBlock).toBe(5)
    expect(t.champion).toEqual({ address: D, playerId: 4 })
    expect(t.bouts.map(b => [b.boutId, b.round])).toEqual([[1, 1], [2, 1], [3, 2]])
    expect(t.entrants.map(e => [e.playerId, e.heroIds[0], e.eliminatedInRound])).toEqual([
      [1, '100', 2],
      [2, '101', 1],
      [3, '102', 1],
      [4, '103', undefined],
    ])
    expect(t.rewardsClaimed).toEqual([{ player: D, token: C, rewardType: 'erc20', tokenId: '0', amount: 1000n }])
  })

  it('marks cancellations, and leaves rounds unknown without a creation event', () => {
    const records = buildTournamentRecords([
      parse('TournamentCanceled', [9, 1, 4, 7]),
      parse('TournamentResultsUpdated', [10, 1, A, B, B, 2, 0, 0]),
    ])
    expect(records.map(r => [r.id, r.status])).toEqual([
      ['9', 'canceled'],
      ['10', 'inProgress'],
    ])
    expect(records[1].bouts[0].round).toBeUndefined()
  })

  it('treats a passed start time with too few entrants as canceled, as the game does', () => {
    const created = parse('TournamentCreatedV2', [11, tournamentV2(2), settingsV2()]) // starts 2026-03-21
    const entered = parse('TournamentEntered', [11, 1, A, 0])
    expect(buildTournamentRecords([created, entered], new Date('2026-03-01'))[0].status).toBe('scheduled')
    expect(buildTournamentRecords([created, entered], new Date('2026-04-01'))[0].status).toBe('canceled')
  })
})
