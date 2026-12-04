#!/usr/bin/env node
/**
 * Exports every Metis tournament, rebuilt from chain logs, as JSON.
 *
 *   npm run build && node scripts/tournament-history.mjs [out.json] [--rpc <url>]
 *
 * Amounts are decimal strings and times ISO strings. Takes a few minutes on the public RPC.
 */
import fs from 'node:fs'
import { ChainId, createDFKClient } from '../dist/index.js'

const args = process.argv.slice(2)
const rpcAt = args.indexOf('--rpc')
const rpcUrl = rpcAt >= 0 ? args.splice(rpcAt, 2)[1] : undefined
const out = args[0] ?? 'tournament-history.json'

const dfk = createDFKClient({ chainId: ChainId.METIS_MAINNET, rpcUrl })
const toBlock = await dfk.provider.getBlockNumber()
const records = await dfk.tournaments.history({
  toBlock,
  onProgress: (at, end) => process.stderr.write(`\rscanned to block ${at} / ${end}`),
})
process.stderr.write('\n')

const json = JSON.stringify(
  { chainId: dfk.chainId, toBlock, generatedAt: new Date().toISOString(), tournaments: records },
  (_, v) => (typeof v === 'bigint' ? v.toString() : v),
  2
)
fs.writeFileSync(out, json)

const count = status => records.filter(r => r.status === status).length
console.log(
  `${records.length} tournaments (${count('completed')} completed, ${count('canceled')} canceled, ` +
    `${count('inProgress')} in progress, ${count('scheduled')} scheduled), ` +
    `${records.reduce((n, r) => n + r.bouts.length, 0)} bouts → ${out}`
)
