export type ParserName = "brawlnetwork" | "beebom" | "game8" | "list-codes";

export interface SourceConfig {
  /** Stable id used in logs and scan summaries. */
  key: string;
  platformSlug: string;
  platform: string;
  url: string;
  parser: ParserName;
}

export type SourceRewardStatus = "active" | "expired";

export interface ExtractedReward {
  title: string;
  code?: string;
  claimLink?: string;
  addedDate?: string;
  category?: string;
  status: SourceRewardStatus;
}

export interface SourceScanResult {
  source: SourceConfig;
  ok: boolean;
  error?: string;
  rewards: ExtractedReward[];
}

export interface MissingReward {
  platformSlug: string;
  platform: string;
  title: string;
  claimLink?: string;
  code?: string;
  category?: string;
  addedDate?: string;
  normalizedKey: string;
  source: string;
  sourceUrl: string;
  reason: string;
}

export interface ExpiredReward {
  platformSlug: string;
  platform: string;
  rewardId: string;
  title: string;
  slug: string;
  claimLink?: string;
  reason: string;
}

export interface MatchReward {
  platformSlug: string;
  title: string;
  normalizedKey: string;
  source: string;
}

export interface PlatformScanOutcome {
  platformSlug: string;
  platform: string;
  sources: SourceScanResult[];
  missing: MissingReward[];
  expired: ExpiredReward[];
  matches: MatchReward[];
  unkeyed: number;
}
