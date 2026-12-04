import {
  TOURNAMENT_STATES,
  TOURNAMENT_TYPES,
  type PlayerTournamentStats,
  type TournamentEntrySettings,
  type TournamentInfo,
  type TournamentPlayer,
} from './types'

// Structs arrive as ethers Results. V1 structs (tournaments 1–252 on Metis) lack the newer fields.
const num = (v: any): number => (v === undefined || v === null ? 0 : Number(v.toString()))
const big = (v: any): bigint => (v === undefined || v === null ? 0n : BigInt(v.toString()))
const date = (v: any): Date => new Date(num(v) * 1000)

/** Parses a `Tournament` / `TournamentV2` struct. */
export function parseTournamentInfo(id: string | number | bigint, raw: any): TournamentInfo {
  return {
    id: id.toString(),
    type: TOURNAMENT_TYPES[num(raw.tournamentType)] ?? 'none',
    state: TOURNAMENT_STATES[num(raw.state)] ?? 'none',
    startTime: date(raw.tournamentStartTime),
    rounds: num(raw.rounds),
    roundLengthMinutes: num(raw.roundLength),
    setupTimeSeconds: num(raw.setupTime),
    bestOf: num(raw.bestOf),
    entrants: num(raw.entrants),
    entrantsClaimed: num(raw.entrantsClaimed),
    currentRound: num(raw.currentRound),
    remainingBoutsInRound: num(raw.remainingBoutsInRound),
    durabilityPerRound: num(raw.durabilityPerRound),
    winXp: num(raw.winExperience),
    lossXp: num(raw.lossExperience),
    shotClock: {
      durationSeconds: num(raw.shotClockDuration),
      bankedSeconds: num(raw.bankedShotClockTime),
      penaltyMode: num(raw.shotClockPenaltyMode),
      forfeitCount: num(raw.shotClockForfeitCount),
    },
    suddenDeathMode: num(raw.suddenDeathMode),
    autoRandom: Boolean(raw.autoRandom),
    sponsored: Boolean(raw.tournamentSponsored),
    hosted: Boolean(raw.tournamentHosted),
  }
}

/** Parses a `TournamentEntrySettings` / `TournamentEntrySettingsV2` struct. */
export function parseTournamentEntrySettings(raw: any): TournamentEntrySettings {
  return {
    entryFee: big(raw.entryFee) * 10n ** big(raw.entryFeeDecimals),
    entryPeriodStart: date(raw.entryPeriodStart),
    minLevel: num(raw.minLevel),
    maxLevel: num(raw.maxLevel),
    minRarity: num(raw.minRarity),
    maxRarity: num(raw.maxRarity),
    minRank: num(raw.minRank),
    maxRank: num(raw.maxRank),
    partyCount: num(raw.partyCount),
    battleInventory: num(raw.battleInventory),
    battleBudget: num(raw.battleBudget),
    minHeroStatScore: num(raw.minHeroStatScore),
    maxHeroStatScore: num(raw.maxHeroStatScore),
    minTeamStatScore: num(raw.minTeamStatScore),
    maxTeamStatScore: num(raw.maxTeamStatScore),
    maxTraitTier: num(raw.maxTraitTier),
    maxHeroTraitScore: num(raw.maxHeroTraitScore),
    maxTeamTraitScore: num(raw.maxTeamTraitScore),
    excludedClasses: big(raw.excludedClasses),
    excludedConsumables: big(raw.excludedConsumables),
    excludedOrigin: big(raw.excludedOrigin),
    includedClasses: [num(raw.includedClass1), num(raw.includedClass2), num(raw.includedClass3)],
    mustIncludeClasses: [Boolean(raw.mustIncludeClass1), Boolean(raw.mustIncludeClass2), Boolean(raw.mustIncludeClass3)],
    allUniqueClasses: Boolean(raw.allUniqueClasses),
    noTripleClasses: Boolean(raw.noTripleClasses),
    onlyPerilousJourney: Boolean(raw.onlyPJ),
    onlyBannermen: Boolean(raw.onlyBannermen),
    requiresQualifierTokens: Boolean(raw.requiresQualifierTokens),
    requiresEquipmentQualifiers: Boolean(raw.requiresEquipmentQualifiers),
    requiresStateQualifiers: Boolean(raw.requiresStateQualifiers),
    requiresEquipmentRestrictions: Boolean(raw.requiresEquipmentRestrictions),
  }
}

export function parseTournamentPlayer(playerId: number, raw: any, heroIds: readonly any[]): TournamentPlayer {
  return {
    playerId,
    address: raw.player,
    heroIds: heroIds.map(h => h.toString()),
    currentRound: num(raw.currentRound),
    lost: Boolean(raw.lostRound),
    won: Boolean(raw.wonTournament),
    receivedPass: Boolean(raw.receivedPass),
    claimed: Boolean(raw.claimed),
  }
}

export function parsePlayerTournamentStats(raw: any): PlayerTournamentStats {
  const last = num(raw.lastTournamentId)
  return {
    entered: num(raw.tournamentEntryCount),
    won: num(raw.tournamentWonCount),
    boutsPlayed: num(raw.tournamentBoutsPlayedCount),
    boutsWon: num(raw.tournamentBoutsWonCount),
    ...(last > 0 ? { lastTournamentId: String(last), lastEntryTime: date(raw.lastTournamentEntryTime) } : {}),
    lastTournamentRoundsFromFirst: num(raw.lastTournamentRoundsFromFirstPlace),
  }
}

/** The 1-based round a bout belongs to: round 1 has 2^(rounds-1) bouts, each later round half as many. */
export function getRoundOfBout(boutId: number, rounds: number): number | undefined {
  let inRound = 2 ** (rounds - 1)
  let cumulative = inRound
  for (let r = 1; r <= rounds; r++) {
    if (boutId <= cumulative) return r
    inRound /= 2
    cumulative += inRound
  }
  return undefined
}
