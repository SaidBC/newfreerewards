import { normalizeRewardKey } from "./normalize.js";
import type {
  ExpiredReward,
  MatchReward,
  MissingReward,
  SourceScanResult,
} from "./types.js";

export interface ExistingReward {
  id: string;
  slug: string;
  name: string;
  status: string;
  links: string[];
  codes: string[];
}

export type ExistingRewardsByPlatform = Record<
  string,
  { rewards: ExistingReward[] }
>;

export interface ComparisonResult {
  missing: MissingReward[];
  expired: ExpiredReward[];
  matches: MatchReward[];
  unkeyed: number;
}

const CLAIM_URL_BUILDERS: Record<string, (code: string) => string> = {
  "genshin-impact": (code) =>
    `https://genshin.hoyoverse.com/en/gift?code=${encodeURIComponent(code)}`,
  "honkai-star-rail": (code) =>
    `https://hsr.hoyoverse.com/gift?code=${encodeURIComponent(code)}`,
};

function claimUrlFor(
  platformSlug: string,
  code: string | undefined,
  fallback: string | undefined,
): string | undefined {
  if (fallback) return fallback;
  if (!code) return undefined;
  return CLAIM_URL_BUILDERS[platformSlug]?.(code);
}

function isAggregatorReward(reward: ExistingReward): boolean {
  const slug = (reward.slug || "").toLowerCase();
  if (slug === "redemption-codes") return true;
  return /^redemption codes$/i.test((reward.name || "").trim());
}

interface KeyedSourceReward {
  title: string;
  claimLink?: string;
  code?: string;
  normalizedKey: string;
  source: string;
  sourceUrl: string;
  category?: string;
  addedDate?: string;
}

export function comparePlatform(params: {
  platformSlug: string;
  platform: string;
  sources: SourceScanResult[];
  existing: ExistingReward[];
}): ComparisonResult {
  const { platformSlug, platform, sources, existing } = params;

  const successful = sources.filter((source) => source.ok);

  const sourceByKey = new Map<string, KeyedSourceReward>();
  let unkeyed = 0;

  for (const source of successful) {
    for (const reward of source.rewards) {
      if (reward.status !== "active") continue;

      const normalizedKey = normalizeRewardKey(
        platformSlug,
        reward.claimLink,
        reward.code,
      );

      if (!normalizedKey) {
        unkeyed += 1;
        continue;
      }

      if (sourceByKey.has(normalizedKey)) continue;

      sourceByKey.set(normalizedKey, {
        title: reward.title,
        claimLink: reward.claimLink,
        code: reward.code,
        normalizedKey,
        source: source.source.key,
        sourceUrl: source.source.url,
        category: reward.category,
        addedDate: reward.addedDate,
      });
    }
  }

  const existingByKey = new Map<string, ExistingReward>();

  for (const reward of existing) {
    const keys = [
      ...reward.links.map((link) => normalizeRewardKey(platformSlug, link)),
      ...reward.codes.map((code) =>
        normalizeRewardKey(platformSlug, null, code),
      ),
    ].filter((key): key is string => Boolean(key));

    for (const key of keys) {
      if (!existingByKey.has(key)) existingByKey.set(key, reward);
    }
  }

  const missing: MissingReward[] = [];
  const matches: MatchReward[] = [];

  for (const entry of sourceByKey.values()) {
    if (existingByKey.has(entry.normalizedKey)) {
      matches.push({
        platformSlug,
        title: entry.title,
        normalizedKey: entry.normalizedKey,
        source: entry.source,
      });
      continue;
    }

    missing.push({
      platformSlug,
      platform,
      title: entry.title,
      claimLink: claimUrlFor(platformSlug, entry.code, entry.claimLink),
      code: entry.code,
      category: entry.category,
      addedDate: entry.addedDate,
      normalizedKey: entry.normalizedKey,
      source: entry.source,
      sourceUrl: entry.sourceUrl,
      reason: `Found on ${entry.source} but not in your rewards list`,
    });
  }

  const expired: ExpiredReward[] = [];

  // Only compare for expiry when at least one source succeeded. A failed source
  // would otherwise make every reward look expired.
  if (successful.length > 0) {
    const sourceKeys = new Set(sourceByKey.keys());

    for (const reward of existing) {
      if (reward.status !== "active") continue;
      if (isAggregatorReward(reward)) continue;

      const keys = [
        ...reward.links.map((link) => normalizeRewardKey(platformSlug, link)),
        ...reward.codes.map((code) =>
          normalizeRewardKey(platformSlug, null, code),
        ),
      ].filter((key): key is string => Boolean(key));

      if (keys.length === 0) continue;
      if (keys.some((key) => sourceKeys.has(key))) continue;

      expired.push({
        platformSlug,
        platform,
        rewardId: reward.id,
        title: reward.name,
        slug: reward.slug,
        claimLink: reward.links[0],
        reason:
          "Not found on any successful source scan; the code may have expired",
      });
    }
  }

  missing.sort((a, b) => a.title.localeCompare(b.title));
  expired.sort((a, b) => a.title.localeCompare(b.title));
  matches.sort((a, b) => a.title.localeCompare(b.title));

  return { missing, expired, matches, unkeyed };
}
