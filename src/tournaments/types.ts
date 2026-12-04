/** Tournaments run on the Metis PVP diamond (Sundered Isles). */

export const TOURNAMENT_TYPES = [
  'none',
  'singleElimination',
  'hostedSingleElimination',
  'doubleElimination',
  'hostedDoubleElimination',
] as const
export type TournamentType = (typeof TOURNAMENT_TYPES)[number]

export const TOURNAMENT_STATES = [
  'none',
  'created',
  'acceptingEntries',
  'bracketCreated',
  'roundStarted',
  'roundEnded',
  'completed',
  'canceled',
] as const
export type TournamentState = (typeof TOURNAMENT_STATES)[number]

export const TOURNAMENT_REWARD_TYPES = ['none', 'erc20', 'erc1155', 'equipment', 'gas', 'pet', 'hero'] as const
export type TournamentRewardType = (typeof TOURNAMENT_REWARD_TYPES)[number]

/** A tournament's format and progress, from contract state or its creation event. */
export interface TournamentInfo {
  id: string
  type: TournamentType
  state: TournamentState
  startTime: Date
  rounds: number
  roundLengthMinutes: number
  /** Hero and skill selection time before each bout. */
  setupTimeSeconds: number
  /** 1 or 3. */
  bestOf: number
  entrants: number
  entrantsClaimed: number
  currentRound: number
  remainingBoutsInRound: number
  durabilityPerRound: number
  winXp: number
  lossXp: number
  shotClock: { durationSeconds: number; bankedSeconds: number; penaltyMode: number; forfeitCount: number }
  /** 0 on tournaments created before sudden death existed. */
  suddenDeathMode: number
  autoRandom: boolean
  sponsored: boolean
  hosted: boolean
}

/** Who may enter and with what. Class, consumable and origin fields are the contract's bitmasks. */
export interface TournamentEntrySettings {
  /** In wei of the entry token (JEWEL). */
  entryFee: bigint
  entryPeriodStart: Date
  minLevel: number
  maxLevel: number
  minRarity: number
  maxRarity: number
  minRank: number
  maxRank: number
  partyCount: number
  battleInventory: number
  battleBudget: number
  minHeroStatScore: number
  maxHeroStatScore: number
  minTeamStatScore: number
  maxTeamStatScore: number
  /** 0 when unset, and on tournaments created before trait limits existed. */
  maxTraitTier: number
  maxHeroTraitScore: number
  maxTeamTraitScore: number
  excludedClasses: bigint
  excludedConsumables: bigint
  excludedOrigin: bigint
  includedClasses: [number, number, number]
  mustIncludeClasses: [boolean, boolean, boolean]
  allUniqueClasses: boolean
  noTripleClasses: boolean
  onlyPerilousJourney: boolean
  onlyBannermen: boolean
  requiresQualifierTokens: boolean
  requiresEquipmentQualifiers: boolean
  requiresStateQualifiers: boolean
  requiresEquipmentRestrictions: boolean
}

/** One entrant in a live tournament. Player ids start at 1 in entry order. */
export interface TournamentPlayer {
  playerId: number
  address: string
  heroIds: string[]
  /** The round they're in, or the round they went out in. */
  currentRound: number
  lost: boolean
  won: boolean
  /** Advanced past round 1 without a bout. */
  receivedPass: boolean
  claimed: boolean
}

/** Lifetime tournament record for an address. Unlike per-tournament data, this is never cleared. */
export interface PlayerTournamentStats {
  entered: number
  won: number
  boutsPlayed: number
  boutsWon: number
  /** Undefined if the player never entered. */
  lastTournamentId?: string
  lastEntryTime?: Date
  lastTournamentRoundsFromFirst: number
}

// ---------------------------------------------------------------- Events

export interface TournamentEventBase {
  tournamentId: string
  blockNumber: number
  transactionHash: string
  logIndex: number
  /** Present when fetched with `timestamps: true`. */
  timestamp?: Date
}

export type TournamentEvent =
  | (TournamentEventBase & { type: 'created'; info: TournamentInfo; entrySettings: TournamentEntrySettings })
  | (TournamentEventBase & { type: 'canceled'; entrants: number; requiredEntrants: number })
  | (TournamentEventBase & { type: 'entered'; playerId: number; player: string; packedPotions: bigint })
  | (TournamentEventBase & { type: 'heroesAssigned'; playerId: number; player: string; heroIds: string[] })
  | (TournamentEventBase & {
      type: 'boutResult'
      /** 1-based; round 1's bouts come first. */
      boutId: number
      playerA: string
      playerB: string
      winner: string
      winnerPlayerId: number
      playerAPotionsUsed: number
      playerBPotionsUsed: number
    })
  | (TournamentEventBase & { type: 'invalidResult'; boutId: number })
  | (TournamentEventBase & { type: 'playerLost'; playerId: number; player: string })
  /** The champion: emitted once, on the final bout. */
  | (TournamentEventBase & { type: 'playerWon'; playerId: number; player: string })
  | (TournamentEventBase & {
      type: 'rewardClaimed'
      player: string
      token: string
      rewardType: TournamentRewardType
      tokenId: string
      amount: bigint
    })
  | (TournamentEventBase & { type: 'xpEarned'; heroId: string; xp: number })
  /** Every entrant has claimed, and the contract has deleted the tournament's state. */
  | (TournamentEventBase & { type: 'fullyCompleted' })

export type TournamentEventType = TournamentEvent['type']

// ---------------------------------------------------------------- History

export interface TournamentBout {
  boutId: number
  /** Needs the tournament's round count, so undefined when its creation event wasn't scanned. */
  round?: number
  playerA: string
  playerB: string
  winner: string
  winnerPlayerId: number
  playerAPotionsUsed: number
  playerBPotionsUsed: number
  blockNumber: number
}

export interface TournamentEntrant {
  playerId: number
  address: string
  /** The latest assignment; empty if the entry event fell outside the scanned range. */
  heroIds: string[]
  /** The round they went out in; undefined for the champion and for players still in. */
  eliminatedInRound?: number
}

export interface TournamentRewardClaim {
  player: string
  token: string
  rewardType: TournamentRewardType
  tokenId: string
  amount: bigint
}

/** Progress fields that a creation event only knows the initial value of. */
export type TournamentProgressField = 'state' | 'entrants' | 'entrantsClaimed' | 'currentRound' | 'remainingBoutsInRound'

/** A tournament's format and rules, without its progress. */
export type TournamentFormat = Omit<TournamentInfo, TournamentProgressField>

/** A tournament rebuilt from its event log. */
export interface TournamentRecord {
  id: string
  /** From the latest creation event; undefined if it fell outside the scanned range. */
  info?: TournamentFormat
  entrySettings?: TournamentEntrySettings
  status: 'scheduled' | 'inProgress' | 'completed' | 'canceled'
  entrants: TournamentEntrant[]
  bouts: TournamentBout[]
  champion?: { address: string; playerId: number }
  rewardsClaimed: TournamentRewardClaim[]
  createdBlock?: number
  completedBlock?: number
}
