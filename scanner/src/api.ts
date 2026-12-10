import type { ExistingRewardsByPlatform } from "./compare.js";
import type { PlatformScanOutcome } from "./types.js";

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

export async function loadExistingRewards(params: {
  baseUrl: string;
  apiKey: string;
}): Promise<ExistingRewardsByPlatform> {
  const response = await fetch(`${trimBase(params.baseUrl)}/api/rewards/list`, {
    headers: { "x-api-key": params.apiKey },
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    throw new Error(
      `Could not load existing rewards: HTTP ${response.status} ${response.statusText}`,
    );
  }

  const payload = (await response.json()) as {
    success?: boolean;
    data?: ExistingRewardsByPlatform;
  };

  if (!payload.success || !payload.data) {
    throw new Error("Could not load existing rewards: unexpected response");
  }

  return payload.data;
}

export interface PostScanResponse {
  newCandidates: number;
  ignoredCandidates: number;
  expiredCandidates: number;
  id: string;
}

export async function postPlatformOutcome(params: {
  baseUrl: string;
  apiKey: string;
  outcome: PlatformScanOutcome;
}): Promise<PostScanResponse> {
  const { outcome } = params;

  const failedSources = outcome.sources
    .filter((source) => !source.ok)
    .map((source) => source.source.url);

  const payload = {
    platformSlug: outcome.platformSlug,
    platform: outcome.platform,
    sourceUrls: outcome.sources.map((source) => source.source.url),
    failedSources,
    apiKeyName: "reward-radar-scanner",
    scanSummary: {
      urlsScanned: outcome.sources.length,
      urlsSucceeded: outcome.sources.filter((source) => source.ok).length,
      urlsFailed: failedSources.length,
      rewardsFound: outcome.sources.reduce(
        (total, source) => total + source.rewards.length,
        0,
      ),
      missingCount: outcome.missing.length,
      expiredCount: outcome.expired.length,
      matchesCount: outcome.matches.length,
      unkeyedCount: outcome.unkeyed,
      failedSources,
      sources: outcome.sources.map((source) => ({
        key: source.source.key,
        url: source.source.url,
        ok: source.ok,
        rewards: source.rewards.length,
        error: source.error ?? null,
      })),
    },
    missingRewards: outcome.missing,
    possiblyExpiredRewards: outcome.expired,
    matches: outcome.matches,
  };

  const response = await fetch(
    `${trimBase(params.baseUrl)}/api/admin/scan-results`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": params.apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60_000),
    },
  );

  const body = (await response.json().catch(() => null)) as {
    success?: boolean;
    error?: string;
    data?: PostScanResponse;
  } | null;

  if (!response.ok || !body?.success || !body.data) {
    throw new Error(
      `POST failed: HTTP ${response.status} ${body?.error ?? response.statusText}`,
    );
  }

  return body.data;
}
