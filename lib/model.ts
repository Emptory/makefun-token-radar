// The token radar's model (radar-3): one snapshot of the protocol universe in, one ranked board out.
//
// radar-3 adds three things on top of radar-2's ranked board:
//   1. a token-odds model: for every pre-token protocol, a 0-1 estimate of the chance its record ends
//      up carrying a token, built as peer-reference inference from the launched protocols (see below),
//   2. a validation shell: hold-out AUC and Brier for the odds model, leave-one-out Spearman tests for
//      every valuation factor, and bootstrap rank intervals for the board's top 20,
//   3. farm verdicts: every row gets farm / watch / skip, a net-per-hour estimate and the reason.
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
// The odds model (peer-reference inference, stated honestly): the snapshot is a single point in time
// and carries no launch events, so no historical backtest is possible or claimed. Instead, protocols
// are grouped by (category, TVL decile); within each group the share of protocols whose record already
// carries a token is the peer reference. Each protocol's odds blend that peer rate with its log TVL and
// age in a logistic score fitted by gradient descent. The hold-out AUC and Brier are measured on a
// slug-hash 80/20 split and grade the procedure; the deployed board odds come from the same procedure
// refit on every protocol. This is "what protocols like this one do", not "what happened last time".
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
export const MODEL_VERSION = 'radar-3';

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
  token_odds: number;
  odds_confidence: OddsConfidence;
  verdict: Verdict;
  net_per_hour_usd: number;
  expected_hours: number;
  farm_cost_usd: number;
  verdict_reason: string;
  farm_steps: string[];
}

/** A farm verdict: what to do with the row, given its odds, its implied value and its farm cost. */
export type Verdict = 'farm' | 'watch' | 'skip';

/** The odds confidence a peer group's size earns: many peers read steady, few read thin. */
export type OddsConfidence = 'high' | 'medium' | 'low';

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
  token_odds: number;
  odds_confidence: OddsConfidence;
  odds_peer_rate: number;
  odds_group_size: number;
  verdict: Verdict;
  net_per_hour_usd: number;
  expected_hours: number;
  farm_cost_usd: number;
  verdict_reason: string;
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
  odds: OddsPanel;
  validation: ValuationValidation;
  bootstrap: RankBootstrap;
  integrity: IntegrityCounts;
  verdict_rules: typeof VERDICT_RULES;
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

// ------------------------------------------------------------------ radar-3: token odds model
//
// HONESTY NOTE, required and repeated on the dashboard: the snapshot is a single point in time and
// carries no launch events, so nothing here is a historical backtest of "did this protocol launch".
// The odds are peer-reference inference: protocols are grouped by (category, TVL decile), the share of
// each group whose record already carries a token is the peer reference, and a logistic score blends
// that peer rate with log TVL and age. The hold-out AUC and Brier grade that procedure on a slug-hash
// 80/20 split; the deployed board odds come from the same procedure refit on every protocol.

/** Whether a protocol's record carries a token: the snapshot's own launch label. */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

/** The FNV-1a hash of a slug: the stable key the odds hold-out splits on. */
export function slugHash(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The 20% hold-out split: every slug whose hash lands in one fifth of the space. */
function isHoldoutSlug(slug: string): boolean {
  return slugHash(slug) % 5 === 0;
}

/** The nine TVL decile cut points over the whole snapshot, ascending. */
export function tvlDecileCuts(protocols: SnapshotProtocol[]): number[] {
  const sorted = protocols.map((p) => p.tvl_usd).sort((a, b) => a - b);
  const cuts: number[] = [];
  for (let d = 1; d <= 9; d++) cuts.push(sorted[Math.min(sorted.length - 1, Math.floor((d / 10) * sorted.length))]!);
  return cuts;
}

/** The decile (0..9) one TVL falls in, given the ascending cut points. */
export function decileOf(tvl: number, cuts: number[]): number {
  let d = 0;
  while (d < cuts.length && tvl >= cuts[d]!) d++;
  return d;
}

/** One protocol's odds inputs: the label, and the three features the logistic score reads. */
interface OddsInput {
  slug: string;
  launched: boolean;
  categoryKey: string;
  groupKey: string;
  logTvl: number;
  ageYears: number;
}

/** Peer launch rates the score reads: by (category, decile) group, by category, and global. */
interface PeerRates {
  group: Map<string, { count: number; launched: number }>;
  category: Map<string, { count: number; launched: number }>;
  global: { count: number; launched: number };
}

/** The odds model's hold-out grade: sizes and the two scores measured on the held-out fifth. */
export interface OddsHoldout {
  n_train: number;
  n_holdout: number;
  positives_holdout: number;
  auc: number;
  brier: number;
  base_rate: number;
}

/** The fitted odds model: coefficients, standardisation stats, the hold-out grade and per-slug scores. */
export interface OddsModel {
  coefficients: [number, number, number, number];
  logTvlMean: number;
  logTvlStd: number;
  ageMean: number;
  ageStd: number;
  holdout: OddsHoldout | null;
  groupSize: Map<string, number>;
  peerRate: Map<string, number>;
  groupKeys: Map<string, string>;
  scores: Map<string, number>;
}

/** The odds panel the dashboard states: the hold-out grade and how the deployed scores were fitted. */
export interface OddsPanel {
  holdout: OddsHoldout | null;
  coefficients: number[];
  groups: number;
  deployed_on: number;
}

/** A count of the peer group's size, for the confidence band one row's odds carry. */
function bump(map: Map<string, { count: number; launched: number }>, key: string, launched: boolean): void {
  const entry = map.get(key);
  if (entry === undefined) map.set(key, { count: 1, launched: launched ? 1 : 0 });
  else {
    entry.count++;
    if (launched) entry.launched++;
  }
}

/** The peer rates built from `rows`, optionally excluding one slug (the leave-one-out the fit uses). */
function peerRatesOf(rows: OddsInput[], excludeSlug: string | null): PeerRates {
  const rates: PeerRates = { group: new Map(), category: new Map(), global: { count: 0, launched: 0 } };
  for (const r of rows) {
    if (r.slug === excludeSlug) continue;
    bump(rates.group, r.groupKey, r.launched);
    bump(rates.category, r.categoryKey, r.launched);
    rates.global.count++;
    if (r.launched) rates.global.launched++;
  }
  return rates;
}

/** The peer rate one row reads: its group's when the group has any member left, else category, else global. */
function rateFor(row: OddsInput, rates: PeerRates): number {
  const g = rates.group.get(row.groupKey);
  if (g !== undefined && g.count > 0) return g.launched / g.count;
  const c = rates.category.get(row.categoryKey);
  if (c !== undefined && c.count > 0) return c.launched / c.count;
  return rates.global.count > 0 ? rates.global.launched / rates.global.count : 0;
}

/** The leave-one-out peer rate a training row reads while fitting: its own label never counts for itself. */
function looRateFor(row: OddsInput, rates: PeerRates): number {
  const g = rates.group.get(row.groupKey);
  if (g !== undefined && g.count > 1) return (g.launched - (row.launched ? 1 : 0)) / (g.count - 1);
  const c = rates.category.get(row.categoryKey);
  if (c !== undefined && c.count > 1) return (c.launched - (row.launched ? 1 : 0)) / (c.count - 1);
  if (rates.global.count > 1) return (rates.global.launched - (row.launched ? 1 : 0)) / (rates.global.count - 1);
  return rateFor(row, rates);
}

/** Mean and population std of two feature columns over `rows`: the standardisation the fit and scores share. */
function standardisation(rows: OddsInput[]): { logTvlMean: number; logTvlStd: number; ageMean: number; ageStd: number } {
  const mean = (vals: number[]): number => vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
  const std = (vals: number[], m: number): number => Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, vals.length));
  const logTvls = rows.map((r) => r.logTvl);
  const ages = rows.map((r) => r.ageYears);
  const logTvlMean = mean(logTvls);
  const ageMean = mean(ages);
  return {
    logTvlMean,
    logTvlStd: Math.max(1e-9, std(logTvls, logTvlMean)),
    ageMean,
    ageStd: Math.max(1e-9, std(ages, ageMean)),
  };
}

/** One row's feature vector: intercept, peer rate, standardised log TVL, standardised age in years. */
function featureVector(row: OddsInput, peerRate: number, stats: { logTvlMean: number; logTvlStd: number; ageMean: number; ageStd: number }): [number, number, number, number] {
  return [1, peerRate, (row.logTvl - stats.logTvlMean) / stats.logTvlStd, (row.ageYears - stats.ageMean) / stats.ageStd];
}

/** The logistic fit: plain gradient descent on the standardised features, deterministic, no randomness. */
function fitLogistic(rows: OddsInput[], rates: PeerRates, stats: ReturnType<typeof standardisation>, loo: boolean): [number, number, number, number] {
  const w: [number, number, number, number] = [0, 0, 0, 0];
  const xs = rows.map((r) => featureVector(r, loo ? looRateFor(r, rates) : rateFor(r, rates), stats));
  const ys = rows.map((r) => (r.launched ? 1 : 0));
  const lr = 0.5;
  const l2 = 1e-4;
  for (let iter = 0; iter < 600; iter++) {
    const grad = [0, 0, 0, 0];
    for (let i = 0; i < rows.length; i++) {
      const x = xs[i]!;
      let z = w[0]!;
      for (let k = 1; k < 4; k++) z += w[k]! * x[k]!;
      const p = 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, z))));
      const d = p - ys[i]!;
      for (let k = 0; k < 4; k++) grad[k]! += d * x[k]!;
    }
    for (let k = 0; k < 4; k++) {
      const reg = k === 0 ? 0 : l2 * w[k]!;
      w[k]! -= lr * (grad[k]! / Math.max(1, rows.length) + reg);
    }
  }
  return w;
}

/** The odds one protocol gets from a fitted model, its rates and stats: the logistic, squashed to 0-1. */
function scoreWith(row: OddsInput, w: [number, number, number, number], rates: PeerRates, stats: ReturnType<typeof standardisation>, loo: boolean): number {
  const x = featureVector(row, loo ? looRateFor(row, rates) : rateFor(row, rates), stats);
  let z = 0;
  for (let k = 0; k < 4; k++) z += w[k]! * x[k]!;
  return 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, z))));
}

/** The area under the ROC curve from scores and 0/1 labels: rank-based, ties counted as half wins. */
export function aucScore(scores: number[], labels: number[]): number {
  const n = scores.length;
  if (n === 0) return 0.5;
  const order = scores.map((_, i) => i).sort((a, b) => scores[a]! - scores[b]!);
  const ranks = new Array<number>(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && scores[order[j + 1]!] === scores[order[i]!]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[order[k]!] = avg;
    i = j + 1;
  }
  let posRankSum = 0;
  let nPos = 0;
  let nNeg = 0;
  for (let k = 0; k < n; k++) {
    if (labels[k] === 1) {
      posRankSum += ranks[k]!;
      nPos++;
    } else nNeg++;
  }
  if (nPos === 0 || nNeg === 0) return 0.5;
  return (posRankSum - (nPos * (nPos + 1)) / 2) / (nPos * nNeg);
}

/** The Brier score: the mean squared gap between the predicted odds and the 0/1 outcome. */
export function brierScore(scores: number[], labels: number[]): number {
  if (scores.length === 0) return NaN;
  let sum = 0;
  for (let i = 0; i < scores.length; i++) sum += (scores[i]! - labels[i]!) ** 2;
  return sum / scores.length;
}

/** The odds model fitted on `protocols`: the hold-out grade from the 80% split, the deploy fit on all. */
export function fitOddsModel(protocols: SnapshotProtocol[], asOf: string, model: ModelConstants = MODEL): OddsModel {
  const cuts = tvlDecileCuts(protocols);
  const rows: OddsInput[] = protocols.map((p) => {
    const categoryKey = p.category ?? 'Other';
    const age = ageDays(asOf, p.listed_at);
    return {
      slug: p.slug,
      launched: hasToken(p),
      categoryKey,
      groupKey: `${categoryKey}|${decileOf(p.tvl_usd, cuts)}`,
      logTvl: Math.log(1 + p.tvl_usd),
      ageYears: (age ?? model.unknown_age_days) / 365.25,
    };
  });
  // The hold-out grade: fit on the 80%, score the held-out fifth, and grade AUC and Brier there.
  const train = rows.filter((r) => !isHoldoutSlug(r.slug));
  const holdout = rows.filter((r) => isHoldoutSlug(r.slug));
  let holdoutGrade: OddsHoldout | null = null;
  if (train.length > 0 && holdout.length > 0) {
    const trainRates = peerRatesOf(train, null);
    const trainStats = standardisation(train);
    const w = fitLogistic(train, trainRates, trainStats, true);
    const scores = holdout.map((r) => scoreWith(r, w, trainRates, trainStats, false));
    const labels = holdout.map((r) => (r.launched ? 1 : 0));
    const positives = labels.reduce((a, b) => a + b, 0);
    holdoutGrade = {
      n_train: train.length,
      n_holdout: holdout.length,
      positives_holdout: positives,
      auc: aucScore(scores, labels),
      brier: brierScore(scores, labels),
      base_rate: positives / holdout.length,
    };
  }
  // The deployed model: the same procedure refit on every protocol, which is what the board's odds read.
  const allRates = peerRatesOf(rows, null);
  const allStats = standardisation(rows);
  const coefficients = fitLogistic(rows, allRates, allStats, false);
  const scores = new Map<string, number>();
  const peerRate = new Map<string, number>();
  const groupKeys = new Map<string, string>();
  const groupSize = new Map<string, number>();
  for (const r of rows) {
    scores.set(r.slug, scoreWith(r, coefficients, allRates, allStats, false));
    peerRate.set(r.slug, rateFor(r, allRates));
    groupKeys.set(r.slug, r.groupKey);
    groupSize.set(r.groupKey, (groupSize.get(r.groupKey) ?? 0) + 1);
  }
  return {
    coefficients,
    logTvlMean: allStats.logTvlMean,
    logTvlStd: allStats.logTvlStd,
    ageMean: allStats.ageMean,
    ageStd: allStats.ageStd,
    holdout: holdoutGrade,
    groupSize,
    peerRate,
    groupKeys,
    scores,
  };
}

/** The confidence a peer group's size earns: 5+ peers high, 3-4 medium, fewer low. */
export function oddsConfidence(groupSize: number): OddsConfidence {
  if (groupSize >= 5) return 'high';
  if (groupSize >= 3) return 'medium';
  return 'low';
}

/** The Spearman rank correlation of two arrays: average ranks for ties, then Pearson on the ranks. */
export function spearman(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return NaN;
  const rank = (vals: number[]): number[] => {
    const order = vals.map((_, i) => i).sort((a, b) => vals[a]! - vals[b]!);
    const ranks = new Array<number>(n);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && vals[order[j + 1]!] === vals[order[i]!]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) ranks[order[k]!] = avg;
      i = j + 1;
    }
    return ranks;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    const dx = rx[i]! - mx;
    const dy = ry[i]! - my;
    cov += dx * dy;
    vx += dx * dx;
    vy += dy * dy;
  }
  if (vx === 0 || vy === 0) return NaN;
  return cov / Math.sqrt(vx * vy);
}

/** One factor's validation row: Spearman of implied vs realised mcap with the factor, and without it. */
export interface FactorCheck {
  factor: 'anchor' | 'momentum' | 'dormancy' | 'chains';
  n: number;
  rho_full: number;
  rho_without: number;
}

/** The valuation model's validation: launched protocols, leave-one-out anchors, one factor dropped at a time. */
export interface ValuationValidation {
  n: number;
  checks: FactorCheck[];
  /** The full model scored with each protocol's own ratio still inside its anchor: the self-reference the LOO removes. */
  rho_in_sample: number;
  /** The full model scored with leave-one-out anchors: the honest rank correlation. */
  rho_loo: number;
}

/**
 * The valuation model's held-out test. The anchor is the one factor read from the same protocols it is
 * scored on, so every implied value here uses a leave-one-out anchor: the category median with the
 * protocol's own mcap/tvl ratio removed (the global median likewise with it removed). Each factor is
 * then dropped once - its multiplier set to 1 - and the Spearman rank correlation against the real
 * market cap is reported with and without it. A factor that matters moves the correlation.
 */
export function validateValuation(protocols: SnapshotProtocol[], asOf: string, model: ModelConstants = MODEL): ValuationValidation {
  const scored = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
  const members = scored.map((p) => ({ key: p.category ?? 'Other', ratio: p.mcap_usd! / p.tvl_usd }));
  const allRatios = members.map((m) => m.ratio);
  const impliedFull: number[] = [];
  const impliedInSample: number[] = [];
  const impliedWithout: Record<'anchor' | 'momentum' | 'dormancy' | 'chains', number[]> = { anchor: [], momentum: [], dormancy: [], chains: [] };
  const mcap: number[] = [];
  for (let i = 0; i < scored.length; i++) {
    const p = scored[i]!;
    const m = members[i]!;
    const catOthers = members.filter((x, j) => x.key === m.key && j !== i).map((x) => x.ratio);
    const pool = catOthers.length >= model.anchor_min_live ? catOthers : allRatios.filter((_, j) => j !== i);
    const anchor = median(pool);
    const catAll = members.filter((x) => x.key === m.key).map((x) => x.ratio);
    const inSampleAnchor = catAll.length >= model.anchor_min_live ? median(catAll) : median(allRatios);
    const mom = momentumMultiplier(p.change_7d, model);
    const dorm = dormancyMultiplier(ageDays(asOf, p.listed_at), model);
    const chains = chainsMultiplier(p.chains, model);
    const base = p.tvl_usd * anchor;
    impliedFull.push(base * mom * dorm * chains);
    impliedInSample.push(p.tvl_usd * inSampleAnchor * mom * dorm * chains);
    impliedWithout.anchor.push(p.tvl_usd);
    impliedWithout.momentum.push(base * dorm * chains);
    impliedWithout.dormancy.push(base * mom * chains);
    impliedWithout.chains.push(base * mom * dorm);
    mcap.push(p.mcap_usd!);
  }
  const rhoFull = spearman(impliedFull, mcap);
  const factors: Array<'anchor' | 'momentum' | 'dormancy' | 'chains'> = ['anchor', 'momentum', 'dormancy', 'chains'];
  return {
    n: scored.length,
    checks: factors.map((factor) => ({ factor, n: scored.length, rho_full: rhoFull, rho_without: spearman(impliedWithout[factor], mcap) })),
    rho_in_sample: spearman(impliedInSample, mcap),
    rho_loo: rhoFull,
  };
}

/** One board row's bootstrap rank interval: the 10th and 90th percentile of its resampled ranks. */
export interface RankInterval {
  slug: string;
  rank: number;
  lo: number;
  hi: number;
  coverage: number;
}

/** The bootstrap result: the draws, the seed and the top-window rows' rank intervals. */
export interface RankBootstrap {
  draws: number;
  seed: number;
  window: number;
  intervals: RankInterval[];
}

/** A seeded PRNG (mulberry32): the bootstrap is deterministic, so the numbers on the page are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The rank bootstrap: the board's top 20 rows are resampled with replacement 200 times, each resample
 * ranked by implied value, and every row's 10th-90th percentile rank (its 80% interval) is reported.
 * A row whose interval barely moves is a rank the board can stand behind.
 */
export function bootstrapTopRanks(board: BoardRow[], draws = 200, seed = 0x7ad3a3): RankBootstrap {
  const window = Math.min(20, board.length);
  const top = board.slice(0, window);
  if (window === 0) return { draws, seed, window, intervals: [] };
  const rand = mulberry32(seed);
  const samples = new Map<string, number[]>();
  const present = new Map<string, number>();
  for (const r of top) samples.set(r.slug, []);
  for (let d = 0; d < draws; d++) {
    const resample: BoardRow[] = [];
    for (let i = 0; i < window; i++) resample.push(top[Math.floor(rand() * window)]!);
    const seen = new Set<string>();
    for (const r of resample) {
      if (!seen.has(r.slug)) {
        seen.add(r.slug);
        present.set(r.slug, (present.get(r.slug) ?? 0) + 1);
      }
    }
    const order = resample.map((_, i) => i).sort((a, b) => resample[b]!.implied_value_usd - resample[a]!.implied_value_usd);
    const ranks = new Array<number>(window);
    let i = 0;
    while (i < window) {
      let j = i;
      while (j + 1 < window && resample[order[j + 1]!]!.implied_value_usd === resample[order[i]!]!.implied_value_usd) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) ranks[order[k]!] = avg;
      i = j + 1;
    }
    for (let k = 0; k < window; k++) samples.get(resample[k]!.slug)!.push(ranks[k]);
  }
  const quantile = (sorted: number[], p: number): number => {
    const pos = p * (sorted.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
  };
  const intervals = top.map((r) => {
    const sorted = samples.get(r.slug)!.slice().sort((a, b) => a - b);
    return {
      slug: r.slug,
      rank: r.rank,
      lo: Math.round(quantile(sorted, 0.1) * 10) / 10,
      hi: Math.round(quantile(sorted, 0.9) * 10) / 10,
      coverage: (present.get(r.slug) ?? 0) / draws,
    };
  });
  return { draws, seed, window, intervals };
}

// ------------------------------------------------------------------ radar-3: farm verdicts

/** The verdict rules, stated once: the dashboard quotes them and the drawer explains each row with them. */
export const VERDICT_RULES = {
  /** Below this peer odds the evidence is too thin to farm, whatever the value. */
  skip_max_odds: 0.08,
  /** Below this net-per-hour the plan's time is worth more spent elsewhere. */
  skip_max_net_per_hour: 50_000,
  /** At or above this peer odds a row can earn the farm verdict. */
  farm_min_odds: 0.25,
  /** At or above this net-per-hour, with the odds above, the row is worth farming now. */
  farm_min_net_per_hour: 250_000,
};

/** The verdict one protocol gets, with its numbers and the reason the rules give it. */
export interface FarmVerdictInfo {
  verdict: Verdict;
  gross_ev_usd: number;
  net_per_hour_usd: number;
  expected_hours: number;
  farm_cost_usd: number;
  reason: string;
}

/** The numeric gas one protocol's chains cost, mirroring gasFor's wording. */
function gasUsd(p: SnapshotProtocol): number {
  const chains = p.chains.map((c) => c.toLowerCase());
  if (chains.includes('ethereum')) return 8;
  if (chains.includes('solana')) return 1;
  if (chains.some((c) => ['arbitrum', 'optimism', 'base', 'polygon', 'bnb chain', 'avalanche'].includes(c))) return 1;
  return 3;
}

/**
 * The active hours the plan asks of the farmer: its one-off minutes plus the weekly and monthly checks
 * spread over the hold window. The hold itself ("N days") is calendar time, not active time, and is
 * not counted. Every time string here is one this module writes, so the parse is safe.
 */
export function expectedHours(steps: FarmStep[], holdDays: number): number {
  let oneOffMin = 0;
  let weeklyMin = 0;
  let monthlyMin = 0;
  for (const s of steps) {
    const m = /^(\d+) minutes/.exec(s.time);
    if (!m) continue;
    const mins = Number(m[1]);
    if (s.time.includes('a week')) weeklyMin += mins;
    else if (s.time.includes('a month')) monthlyMin += mins;
    else oneOffMin += mins;
  }
  const hours = oneOffMin / 60 + (weeklyMin * holdDays) / 7 / 60 + (monthlyMin * holdDays) / 30 / 60;
  return Math.max(0.5, Math.round(hours * 10) / 10);
}

/**
 * The verdict one board row gets. The gross expected value is implied x odds; the farm cost is the
 * capital the plan ties up plus its gas over the hold window; the net-per-hour is what is left per
 * active hour. Small protocols with thin peer odds and little left per hour are skipped: their cost is
 * the same, their return is not.
 */
export function farmVerdict(implied: number, odds: number, steps: FarmStep[], p: SnapshotProtocol, age: number | null): FarmVerdictInfo {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const cost = Math.round(capital + gasUsd(p) + 2 * (hold / 7) + 3);
  const hours = expectedHours(steps, hold);
  const gross = implied * odds;
  const netPerHour = (gross - cost) / hours;
  const rules = VERDICT_RULES;
  const oddsPct = `${Math.round(odds * 100)}%`;
  const perHour = `$${Math.max(0, Math.round(netPerHour)).toLocaleString('en-US')}`;
  let verdict: Verdict;
  let reason: string;
  if (odds < rules.skip_max_odds || netPerHour < rules.skip_max_net_per_hour) {
    verdict = 'skip';
    reason = odds < rules.skip_max_odds
      ? `Skip: peer odds are thin (${oddsPct}), below the ${Math.round(rules.skip_max_odds * 100)}% evidence floor; the $${cost} plan is not worth running on this little evidence.`
      : `Skip: the plan nets only ${perHour}/hour after $${cost} of capital and gas - small return for the occupied hours.`;
  } else if (odds >= rules.farm_min_odds && netPerHour >= rules.farm_min_net_per_hour) {
    verdict = 'farm';
    reason = `Farm: ${oddsPct} peer odds and ${perHour}/hour net of the $${cost} plan clear the ${Math.round(rules.farm_min_odds * 100)}% and $${rules.farm_min_net_per_hour.toLocaleString('en-US')}/hour bars.`;
  } else {
    verdict = 'watch';
    reason = `Watch: ${oddsPct} peer odds and ${perHour}/hour net of $${cost} - real evidence, but short of the farm bars; re-check as the window opens.`;
  }
  return { verdict, gross_ev_usd: Math.round(gross), net_per_hour_usd: Math.round(netPerHour), expected_hours: hours, farm_cost_usd: cost, reason };
}

/** The integrity counts the cover's completeness strip states: every protocol accounted for, one way or the other. */
export interface IntegrityCounts {
  total: number;
  launched: number;
  pre_token: number;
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
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL, odds: OddsModel = fitOddsModel(snapshot.protocols, snapshot.as_of, model)): BoardRow[] {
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
  return scored.map((s, i) => {
    const steps = farmSteps(s.p, s.v.age);
    const verdict = farmVerdict(s.v.implied, odds.scores.get(s.p.slug) ?? 0, steps, s.p, s.v.age);
    return {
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
      token_odds: Math.round((odds.scores.get(s.p.slug) ?? 0) * 1e4) / 1e4,
      odds_confidence: oddsConfidence(odds.groupSize.get(odds.groupKeys.get(s.p.slug) ?? '') ?? 0),
      verdict: verdict.verdict,
      net_per_hour_usd: verdict.net_per_hour_usd,
      expected_hours: verdict.expected_hours,
      farm_cost_usd: verdict.farm_cost_usd,
      verdict_reason: verdict.reason,
      farm_steps: steps.map(stepText),
    };
  });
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
export function radarRow(row: BoardRow, odds: OddsModel): RadarRow {
  const groupKey = odds.groupKeys.get(row.slug) ?? '';
  const groupSize = odds.groupSize.get(groupKey) ?? 0;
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
    token_odds: row.token_odds,
    odds_confidence: row.odds_confidence,
    odds_peer_rate: Math.round((odds.peerRate.get(row.slug) ?? 0) * 1e4) / 1e4,
    odds_group_size: groupSize,
    verdict: row.verdict,
    net_per_hour_usd: row.net_per_hour_usd,
    expected_hours: row.expected_hours,
    farm_cost_usd: row.farm_cost_usd,
    verdict_reason: row.verdict_reason,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL, odds: OddsModel = fitOddsModel(snapshot.protocols, snapshot.as_of, model)): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model, odds);
  const live = liveRows(snapshot);
  const anchors = computeAnchors(snapshot.protocols, model);
  const validation = validateValuation(snapshot.protocols, snapshot.as_of, model);
  const bootstrap = bootstrapTopRanks(board);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const launched = snapshot.protocols.filter(hasToken).length;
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
    odds: {
      holdout: odds.holdout === null ? null : { ...odds.holdout, auc: round4(odds.holdout.auc), brier: round4(odds.holdout.brier), base_rate: round4(odds.holdout.base_rate) },
      coefficients: odds.coefficients.map((c) => round4(c)),
      groups: odds.groupSize.size,
      deployed_on: snapshot.protocols.length,
    },
    validation,
    bootstrap,
    integrity: { total: snapshot.protocols.length, launched, pre_token: snapshot.protocols.length - launched },
    verdict_rules: VERDICT_RULES,
    rows: board.map((r) => radarRow(r, odds)),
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
