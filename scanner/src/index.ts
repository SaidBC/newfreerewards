import "dotenv/config";
import { SOURCES } from "./config.js";
import { fetchHtml } from "./fetch.js";
import { parseSource } from "./parsers/index.js";
import { comparePlatform } from "./compare.js";
import { loadExistingRewards, postPlatformOutcome } from "./api.js";
import type {
  PlatformScanOutcome,
  SourceConfig,
  SourceScanResult,
} from "./types.js";

function log(message: string): void {
  console.log(`[radar] ${message}`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function scanSource(source: SourceConfig): Promise<SourceScanResult> {
  try {
    const html = await fetchHtml(source.url);
    const rewards = parseSource(source.parser, html);
    log(`${source.key}: ${rewards.length} active rewards`);
    return { source, ok: true, rewards };
  } catch (error) {
    log(`${source.key}: FAILED (${errorMessage(error)})`);
    return { source, ok: false, error: errorMessage(error), rewards: [] };
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.slice(2).includes("--dry-run");

  const baseUrl = process.env.NFR_API_BASE?.trim();
  const apiKey = process.env.SCAN_API_KEY?.trim();

  if (!baseUrl || !apiKey) {
    console.error(
      "NFR_API_BASE and SCAN_API_KEY must be set (see scanner/.env.example).",
    );
    process.exit(1);
  }

  const platformFilter = (process.env.NFR_PLATFORMS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const sources = platformFilter.length
    ? SOURCES.filter((source) => platformFilter.includes(source.platformSlug))
    : SOURCES;

  if (sources.length === 0) {
    console.error("No sources matched NFR_PLATFORMS.");
    process.exit(1);
  }

  const groups = new Map<
    string,
    { platform: string; sources: SourceConfig[] }
  >();

  for (const source of sources) {
    const group = groups.get(source.platformSlug);
    if (group) {
      group.sources.push(source);
    } else {
      groups.set(source.platformSlug, {
        platform: source.platform,
        sources: [source],
      });
    }
  }

  log(`Loading existing rewards from ${baseUrl}`);
  const existing = await loadExistingRewards({ baseUrl, apiKey });

  log(`Scanning ${sources.length} sources across ${groups.size} platforms`);
  const scanResults = new Map<string, SourceScanResult>();
  await Promise.all(
    sources.map(async (source) => {
      scanResults.set(source.key, await scanSource(source));
    }),
  );

  let posted = 0;
  let failed = 0;

  for (const [platformSlug, group] of groups) {
    const sourceResults = group.sources.map(
      (source) => scanResults.get(source.key)!,
    );

    const outcome: PlatformScanOutcome = {
      platformSlug,
      platform: group.platform,
      sources: sourceResults,
      ...comparePlatform({
        platformSlug,
        platform: group.platform,
        sources: sourceResults,
        existing: existing[platformSlug]?.rewards ?? [],
      }),
    };

    const failedSources = sourceResults.filter((source) => !source.ok).length;
    const status = `${outcome.missing.length} new, ${outcome.expired.length} possibly expired, ${outcome.matches.length} matched${failedSources ? `, ${failedSources} source(s) failed` : ""}`;

    if (dryRun) {
      log(`[dry-run] ${platformSlug}: ${status}`);
      for (const missing of outcome.missing) {
        console.log(
          `  [missing] ${missing.title} | ${missing.code ?? missing.claimLink ?? "-"} | ${missing.source}`,
        );
      }
      for (const expired of outcome.expired) {
        console.log(
          `  [expired?] ${expired.title} | ${expired.claimLink ?? "-"}`,
        );
      }
      continue;
    }

    try {
      const result = await postPlatformOutcome({ baseUrl, apiKey, outcome });
      posted += 1;
      log(
        `${platformSlug}: ${status} -> ${result.newCandidates} queued (${result.ignoredCandidates} ignored)`,
      );
    } catch (error) {
      failed += 1;
      log(`${platformSlug}: POST FAILED (${errorMessage(error)})`);
    }
  }

  log(`Finished: ${posted} platform scan(s) posted, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("[radar] fatal:", error);
  process.exit(1);
});
