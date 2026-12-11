// The token radar's model (radar-2): one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// pre-token protocols below the watchlist floor with the most TVL: the early rows the radar exists to
// find. A protocol is pre-token when its record carries no token (no market cap, no CoinGecko id, no
// symbol); protocols whose token already trades are kept apart in the Live token view, shown as the
// market's own figures, and never mixed into the ranked board.
//
// Implied value is anchored to the market the snapshot itself carries. Roughly two hundred protocols
// in the snapshot already trade, so their own mcap_usd / tvl_usd ratios are the best available evidence
// of what a token is worth against its TVL:
//
//   anchor(category) = median(mcap_usd / tvl_usd) over the launched protocols of that category
//                      (tvl > 0, mcap > 0, CEX excluded); a category with fewer than
//                      anchor_min_live launched protocols falls back to the global median.
//
//   momentum = 1 + clamp(change_7d, momentum_floor, momentum_cap) / 100 x momentum_weight
//   dormancy = dormancy_floor + dormancy_range x exp(-((ln(age_days/365) - ln(peak/365))^2) / (2 x sigma^2))
//              a bell in log-age space, peaking at dormancy_peak_days (~1.5 years): long token-less
//              runs are either "building something big" or "never launching", and both ends taper off.
//   chains   = 1 + chain_bonus x min(chain_count - 1, chain_bonus_max)   (multi-chain reads as mature)
//
//   implied  = max(1, round(tvl_usd x anchor x momentum x dormancy x chains))
//
// Every figure comes from the snapshot's own record: no protocol name is special-cased and no list of
// names is hardcoded. The constants are stated in the dashboard's model panel and changeable here.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  /** A category needs this many launched protocols to keep its own anchor. */
  anchor_min_live: number;
  momentum_weight: number;
  momentum_floor: number;
  momentum_cap: number;
  dormancy_floor: number;
  dormancy_range: number;
  dormancy_peak_days: number;
  dormancy_sigma: number;
  unknown_age_days: number;
  chain_bonus: number;
  chain_bonus_max: number;
}

export const MODEL: ModelConstants = {
  anchor_min_live: 5,
  momentum_weight: 0.35,
  momentum_floor: -60,
  momentum_cap: 150,
  dormancy_floor: 0.75,
  dormancy_range: 0.45,
  dormancy_peak_days: 547,
  dormancy_sigma: 0.55,
  unknown_age_days: 365,
  chain_bonus: 0.05,
  chain_bonus_max: 4,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 48;

/** One anchor: the launch multiple a category's own launched protocols imply (or the global fallback). */
export interface CategoryAnchor {
  category: string;
  multiple: number;
  count: number;
  source: 'category' | 'global';
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    anchor_multiple: number;
    anchor_source: 'category' | 'global';
    anchor_count: number;
    growth_pct: number;
    momentum_multiplier: number;
    dormancy_multiplier: number;
    chains_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: the breakdown factors, and the exact farm steps board.json carries. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  anchor_multiple: number;
  anchor_source: 'category' | 'global';
  anchor_count: number;
  growth_pct: number;
  momentum_multiplier: number;
  dormancy_multiplier: number;
  chains_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  mcap_tvl: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the anchor table, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_anchor: number;
  anchors: CategoryAnchor[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of `values`, or 0 when there are none. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The launch-multiple anchors: for every category with launched protocols, the median mcap/tvl of its
 * own protocols; categories with fewer than anchor_min_live of them (and any category the board names
 * that has none) fall back to the global median. CEX protocols are excluded: an exchange token's cap
 * says nothing about a protocol's TVL.
 */
export function computeAnchors(protocols: SnapshotProtocol[], model: ModelConstants = MODEL): { global: number; table: CategoryAnchor[] } {
  const ratios: number[] = [];
  const byCategory = new Map<string, number[]>();
  for (const p of protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0 || p.category === 'CEX') continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    ratios.push(ratio);
    const key = p.category ?? 'Other';
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const global = median(ratios);
  const table: CategoryAnchor[] = [];
  for (const [category, list] of byCategory) {
    const own = list.length >= model.anchor_min_live;
    table.push({ category, multiple: own ? median(list) : global, count: list.length, source: own ? 'category' : 'global' });
  }
  table.sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  return { global, table };
}

/** The anchor one protocol gets: its category's own when that has enough evidence, else the global median. */
export function anchorFor(category: string | null, anchors: { global: number; table: CategoryAnchor[] }): CategoryAnchor {
  const own = anchors.table.find((a) => a.category === (category ?? 'Other'));
  if (own !== undefined) return own;
  return { category: category ?? 'Other', multiple: anchors.global, count: 0, source: 'global' };
}

/** The valuation one protocol gets under `model` and the anchors: every factor, and their product. */
export interface Valuation {
  implied: number;
  growthPct: number;
  momentumMult: number;
  dormancyMult: number;
  chainsMult: number;
  anchor: CategoryAnchor;
  age: number | null;
}

/** The momentum factor: clamped seven-day growth, weighted, never below 1 - weight x |floor|. */
export function momentumMultiplier(change7d: number | null, model: ModelConstants): number {
  const pct = Math.min(model.momentum_cap, Math.max(model.momentum_floor, finite(change7d, 0)));
  return 1 + (pct / 100) * model.momentum_weight;
}

/**
 * The dormancy factor: a bell in log-age space centred on dormancy_peak_days. A protocol that has run
 * without a token for about 1-2 years reads as "building something worth launching"; brand-new or
 * very old token-less runs taper back toward the floor. Age unknown uses unknown_age_days.
 */
export function dormancyMultiplier(age: number | null, model: ModelConstants): number {
  const ageForModel = Math.max(age ?? model.unknown_age_days, 30);
  const x = Math.log(ageForModel / 365);
  const mu = Math.log(model.dormancy_peak_days / 365);
  const bump = Math.exp(-((x - mu) ** 2) / (2 * model.dormancy_sigma ** 2));
  return model.dormancy_floor + model.dormancy_range * bump;
}

/** The chain factor: each extra chain adds chain_bonus, up to chain_bonus_max of them. */
export function chainsMultiplier(chains: string[], model: ModelConstants): number {
  return 1 + model.chain_bonus * Math.min(Math.max(chains.length, 1) - 1, model.chain_bonus_max);
}

/** The three multipliers, the anchor and the implied value one protocol gets under `model`. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants, anchors: { global: number; table: CategoryAnchor[] }): Valuation {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.momentum_cap, Math.max(model.momentum_floor, rawGrowth));
  const momentumMult = 1 + (growthPct / 100) * model.momentum_weight;
  const dormancyMult = dormancyMultiplier(age, model);
  const chainsMult = chainsMultiplier(protocol.chains, model);
  const anchor = anchorFor(protocol.category, anchors);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * anchor.multiple * momentumMult * dormancyMult * chainsMult));
  return { implied, growthPct, momentumMult, dormancyMult, chainsMult, anchor, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const anchors = computeAnchors(snapshot.protocols, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped. Never a replacement
  // for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, model, anchors) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      // Full-precision factors: the dashboard recomputes implied_value_usd from these very numbers and
      // shows that the page's arithmetic and board.json are the same arithmetic.
      anchor_multiple: s.v.anchor.multiple,
      anchor_source: s.v.anchor.source,
      anchor_count: s.v.anchor.count,
      growth_pct: s.v.growthPct,
      momentum_multiplier: s.v.momentumMult,
      dormancy_multiplier: s.v.dormancyMult,
      chains_multiplier: s.v.chainsMult,
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The gas estimate one action on this protocol's chains costs, from the chains themselves. */
function gasFor(p: SnapshotProtocol): string {
  const chains = p.chains.map((c) => c.toLowerCase());
  if (chains.includes('ethereum')) return 'about $8 of gas on Ethereum mainnet';
  if (chains.includes('solana')) return 'under $1 of gas on Solana';
  if (chains.some((c) => ['arbitrum', 'optimism', 'base', 'polygon', 'bnb chain', 'avalanche'].includes(c))) return 'about $1 of gas on an L2 or sidechain';
  return 'about $3 of gas at typical fees';
}

/** How much capital one farm position needs: a tier of the protocol's own TVL, $50 to $400. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 400;
  if (p.tvl_usd >= 500_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 20_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Which plan family a protocol falls in, from its category alone; every family gets concrete steps. */
type PlanKind = 'lending' | 'dex' | 'bridge' | 'staking' | 'derivatives' | 'rwa' | 'curators' | 'insurance' | 'generic';

function planKindOf(p: SnapshotProtocol): PlanKind {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('staking') || c.includes('restaking')) return 'staking';
  if (c.includes('dex') || c.includes('yield') || c.includes('farm') || c.includes('liquidity')) return 'dex';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('synthetic') || c.includes('basis') || c.includes('prediction') || c.includes('option')) return 'derivatives';
  if (c.includes('rwa') || c.includes('stable') || c.includes('anchor') || c.includes('btc') || c.includes('reserve')) return 'rwa';
  if (c.includes('curator') || c.includes('allocator') || c.includes('index')) return 'curators';
  if (c.includes('insurance')) return 'insurance';
  return 'generic';
}

/**
 * A protocol's farm plan: seven steps, each an action with a dollar amount derived from its TVL, a gas
 * estimate derived from its chains, and a time. The action family comes from the category alone; the
 * amounts, the hold window and the exit triggers come from the protocol's own record. No name is
 * special-cased.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const name = p.name;
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(p);
  const kind = planKindOf(p);

  const wallet: FarmStep = {
    text: `Set up a dedicated wallet for ${name} farming: fund it with $${capital} for the first action plus gas, and keep the seed phrase offline.`,
    cost: 'about $3 of gas for the first approval',
    time: '5 minutes',
  };
  const weekly: FarmStep = {
    text: `Make one qualifying action on ${name} every week - an extra deposit, a borrow, a swap, an LP mint or a governance vote - so activity spans the whole window.`,
    cost: `about $2 of gas, and the $${capital} stays deployed`,
    time: '10 minutes a week',
  };
  const holdStep: FarmStep = {
    text: `Keep the position open for at least ${hold} days without unwinding, so the activity is counted in more than one snapshot.`,
    cost: `the $${capital} stays in the position`,
    time: `${hold} days`,
  };
  const log: FarmStep = {
    text: `Journal the wallet, every transaction hash and the dates, and claim any rewards only from the link ${name} publishes on its own site.`,
    cost: 'nothing but the journal',
    time: '5 minutes',
  };

  let core: FarmStep[];
  let exit: FarmStep;
  if (kind === 'lending') {
    core = [
      {
        text: `Supply $${capital} of USDC to ${name} on ${chain} and keep the deposit: the position is the collateral the whole plan runs on.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `Borrow up to 30% of the supply against the position (about $${Math.round(capital * 0.3)}) and leave the debt open; one loop is enough to double the activity signal.`,
        cost: `${gas}, and the borrowed asset stays as debt`,
        time: '10 minutes',
      },
    ];
    exit = {
      text: `Withdraw if ${name}'s TVL falls more than 30% below the entry-day level, if bad debt or utilization spikes, or if 90 days pass with no launch signal; otherwise keep farming.`,
      cost: 'about $3 of gas to unwind back to your wallet',
      time: '10 minutes when you exit',
    };
  } else if (kind === 'dex') {
    core = [
      {
        text: `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain} - half and half in the paired assets, or one-sided where the pool allows it.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `Claim the pool's fees once a month and restake them where ${name} supports compounding; note each claim in the farm journal.`,
        cost: `${gas} per claim`,
        time: '5 minutes a month',
      },
    ];
    exit = {
      text: `Withdraw if the pool's TVL drops more than 40% from entry, if volume falls three weeks in a row, or if impermanent loss outruns the fees collected.`,
      cost: 'about $3 of gas to unwind back to your wallet',
      time: '10 minutes when you exit',
    };
  } else if (kind === 'bridge') {
    const from = p.chains.length > 0 ? p.chains[0]! : 'your main chain';
    const to = p.chains.length > 1 ? p.chains[1]! : chain;
    core = [
      {
        text: `Bridge $${capital} of USDC from ${from} to ${to} through ${name}; this is the deposit the points system watches.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `Spend the bridged funds on the destination chain: at least two transactions, one swap and one deposit into a local app, so the volume counts.`,
        cost: 'about $2 of gas per transaction',
        time: '20 minutes',
      },
    ];
    exit = {
      text: `Move the funds out by an alternative route if ${name} pauses withdrawals, if its TVL drops more than 50%, or if any security incident is reported.`,
      cost: 'about $3 of gas for the return bridge',
      time: '10 minutes when you exit',
    };
  } else if (kind === 'staking') {
    core = [
      {
        text: `Stake $${capital} of the chain's native staking asset through ${name} on ${chain} and keep the receipt token.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `If ${name} runs a boost or restaking module, deposit the receipt into it once so the same stake earns a second stream of activity.`,
        cost: `${gas} for the deposit`,
        time: '10 minutes',
      },
    ];
    exit = {
      text: `Unstake if a validator the receipt delegates to is slashed, if the receipt trades more than 5% below the underlying, or if TVL falls more than 40%.`,
      cost: 'about $3 of gas to unstake',
      time: '10 minutes when you exit',
    };
  } else if (kind === 'derivatives') {
    core = [
      {
        text: `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small position of about $${Math.round(capital * 0.2)} notional to generate trade volume.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '20 minutes',
      },
      {
        text: `Set a stop at 20% on the position and leave the margin untouched; the farm counts consistent volume, not profit.`,
        cost: 'no fee to set the stop',
        time: '5 minutes',
      },
    ];
    exit = {
      text: `Close the position and withdraw if open interest collapses, if TVL falls more than 40%, or if funding stays against you for two weeks.`,
      cost: 'about $3 of gas to close and unwind',
      time: '10 minutes when you exit',
    };
  } else if (kind === 'rwa') {
    core = [
      {
        text: `Mint or deposit $${capital} of the protocol's asset through ${name} on ${chain} and hold it; RWA farms count mint-and-hold, not trades.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `Run one redemption or adjustment cycle if ${name} supports it, so the wallet shows more than a single transaction.`,
        cost: `${gas} per cycle`,
        time: '10 minutes',
      },
    ];
    exit = {
      text: `Exit if the underlying asset depegs, if an attestation or oracle fails, or if ${name}'s TVL falls more than 30%.`,
      cost: 'about $3 of gas to redeem',
      time: '10 minutes when you exit',
    };
  } else if (kind === 'curators') {
    core = [
      {
        text: `Deposit $${capital} into a ${name} vault on ${chain} and keep the share token; curator farms count deposits held, not trades.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `Review the vault's strategy page weekly and change nothing unless the strategy itself moves; note each review in the journal.`,
        cost: 'no fee to review',
        time: '5 minutes a week',
      },
    ];
    exit = {
      text: `Withdraw if the vault's strategy drawdown passes 25%, if the curator stops reporting, or if TVL falls more than 40%.`,
      cost: 'about $3 of gas to withdraw the shares',
      time: '10 minutes when you exit',
    };
  } else if (kind === 'insurance') {
    core = [
      {
        text: `Buy $${capital} of cover from ${name} on ${chain} and keep the policy open for the whole window.`,
        cost: `$${capital} of premium and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `If ${name} lets policyholders vote or stake their cover, do one of those with the policy so the position shows ongoing activity.`,
        cost: `${gas} per action`,
        time: '10 minutes',
      },
    ];
    exit = {
      text: `Let the cover lapse and withdraw the remainder if TVL falls more than 40% or the protocol stops renewing policies.`,
      cost: 'nothing if the policy lapses on its own',
      time: '5 minutes when you exit',
    };
  } else {
    core = [
      {
        text: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open for the whole window.`,
        cost: `$${capital} of capital and ${gas}`,
        time: '15 minutes',
      },
      {
        text: `Complete one further interaction ${name} counts - a claim, a vote or a restake - so the wallet shows more than a single transaction.`,
        cost: `${gas} per interaction`,
        time: '10 minutes',
      },
    ];
    exit = {
      text: `Withdraw if ${name}'s TVL falls more than 40% from the entry level or if the team stops shipping for a quarter.`,
      cost: 'about $3 of gas to withdraw',
      time: '10 minutes when you exit',
    };
  }
  return [wallet, ...core, weekly, holdStep, exit, log];
}

/** The live-token protocols with a real market cap, by mcap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      mcap_tvl: p.tvl_usd > 0 && p.mcap_usd !== null ? p.mcap_usd / p.tvl_usd : null,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, carrying the breakdown and the exact farm steps. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    anchor_multiple: row.model.anchor_multiple,
    anchor_source: row.model.anchor_source,
    anchor_count: row.model.anchor_count,
    growth_pct: row.model.growth_pct,
    momentum_multiplier: row.model.momentum_multiplier,
    dormancy_multiplier: row.model.dormancy_multiplier,
    chains_multiplier: row.model.chains_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const anchors = computeAnchors(snapshot.protocols, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: cleanSource(snapshot.source),
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_anchor: round4(anchors.global),
    anchors: anchors.table.map((a) => ({ ...a, multiple: round4(a.multiple) })),
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot's source line with any URL taken out: the page never needs to name a network address. */
function cleanSource(source: string): string {
  return source
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
