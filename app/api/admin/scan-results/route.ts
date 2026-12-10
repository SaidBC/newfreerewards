import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import serverEnv from "@/utils/serverEnv";
import { normalizeRewardKey } from "@/lib/scanKeys";
import { notifyScanResult } from "@/lib/notify";

export const dynamic = "force-dynamic";

interface IncomingCandidate {
  platformSlug?: string;
  platform?: string;
  title?: string;
  name?: string;
  myName?: string;
  rewardId?: string;
  suggestedSlug?: string;
  claimLink?: string;
  claimUrl?: string;
  myLink?: string;
  code?: string;
  normalizedKey?: string;
  source?: string;
  category?: string;
  addedDate?: string;
  reason?: string;
  [key: string]: unknown;
}

type SummaryShape = Record<string, unknown>;

/**
 * POST /api/admin/scan-results
 *
 * Accepts scan results from the standalone scanner.
 * Requires X-API-Key header matching SCAN_API_KEY env var.
 *
 * Missing candidates are deduplicated through DiscoveredLink so that ignored
 * or already-approved rewards do not show up again on every scan.
 */
export async function POST(req: NextRequest) {
  try {
    const apiKey = req.headers.get("x-api-key");

    if (!apiKey || apiKey !== serverEnv.SCAN_API_KEY) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const body = await req.json();

    if (!body.scanSummary || !body.sourceUrls) {
      return NextResponse.json(
        {
          success: false,
          error: "Missing required fields: scanSummary, sourceUrls",
        },
        { status: 400 },
      );
    }

    const sourceUrls: string[] = Array.isArray(body.sourceUrls)
      ? body.sourceUrls
      : [String(body.sourceUrls)];
    const defaultPlatformSlug: string | null = body.platformSlug || null;

    const incomingMissing: IncomingCandidate[] = Array.isArray(
      body.missingRewards,
    )
      ? body.missingRewards
      : [];

    const seenKeys = new Set<string>();
    const missingRewards: Record<string, unknown>[] = [];
    let ignoredCount = 0;
    let unkeyedCount = 0;

    for (const candidate of incomingMissing) {
      const platformSlug =
        candidate.platformSlug || defaultPlatformSlug || null;
      const claimUrl =
        candidate.claimLink || candidate.claimUrl || candidate.myLink || null;
      const code = typeof candidate.code === "string" ? candidate.code : null;
      const title =
        candidate.title || candidate.name || candidate.myName || null;

      const normalizedKey =
        candidate.normalizedKey ||
        normalizeRewardKey(platformSlug, claimUrl, code);

      if (!normalizedKey) {
        unkeyedCount += 1;
        continue;
      }

      if (seenKeys.has(normalizedKey)) continue;
      seenKeys.add(normalizedKey);

      const discovered = await prisma.discoveredLink.upsert({
        where: { normalizedKey },
        create: {
          normalizedKey,
          platformSlug,
          title,
          claimUrl,
          code,
        },
        update: {
          lastSeenAt: new Date(),
          ...(title ? { title } : {}),
          ...(claimUrl ? { claimUrl } : {}),
          ...(code ? { code } : {}),
        },
      });

      if (discovered.status !== "NEW") {
        ignoredCount += 1;
        continue;
      }

      missingRewards.push({
        ...candidate,
        platformSlug,
        claimLink: claimUrl,
        code,
        normalizedKey,
        discoveredLinkId: discovered.id,
      });
    }

    const expiredRewards: Record<string, unknown>[] = Array.isArray(
      body.possiblyExpiredRewards,
    )
      ? body.possiblyExpiredRewards
      : [];
    const matches: Record<string, unknown>[] = Array.isArray(body.matches)
      ? body.matches
      : [];

    const sourceSummary = (body.scanSummary as SummaryShape) || {};
    const failedSources: string[] = Array.isArray(body.failedSources)
      ? body.failedSources
      : Array.isArray(sourceSummary.failedSources)
        ? (sourceSummary.failedSources as string[])
        : [];

    const summary: SummaryShape = {
      ...sourceSummary,
      missingCount: missingRewards.length,
      possiblyExpiredCount: expiredRewards.length,
      ignoredCount,
      unkeyedCount,
    };

    const scanResult = await prisma.scanResult.create({
      data: {
        status: "COMPLETED",
        reviewStatus:
          missingRewards.length > 0 || expiredRewards.length > 0
            ? "NEW"
            : "REVIEWED",
        sourceUrls,
        platformSlug: defaultPlatformSlug,
        summary: summary as Prisma.InputJsonValue,
        missingRewards: missingRewards as Prisma.InputJsonValue,
        expiredRewards: expiredRewards as Prisma.InputJsonValue,
        matches: matches as Prisma.InputJsonValue,
        rawOutput: body as Prisma.InputJsonValue,
        error: null,
        apiKeyName: body.apiKeyName || null,
        completedAt: new Date(),
      },
    });

    if (seenKeys.size > 0) {
      await prisma.discoveredLink.updateMany({
        where: { normalizedKey: { in: [...seenKeys] } },
        data: { scanResultId: scanResult.id },
      });
    }

    if (
      missingRewards.length > 0 ||
      expiredRewards.length > 0 ||
      failedSources.length > 0
    ) {
      await notifyScanResult({
        newCount: missingRewards.length,
        expiredCount: expiredRewards.length,
        totalScanned:
          typeof sourceSummary.urlsScanned === "number"
            ? sourceSummary.urlsScanned
            : sourceUrls.length,
        failedSources,
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: scanResult.id,
        newCandidates: missingRewards.length,
        ignoredCandidates: ignoredCount,
        expiredCandidates: expiredRewards.length,
      },
    });
  } catch (error) {
    console.error("Scan result error:", error);

    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}

/**
 * GET /api/admin/scan-results
 *
 * Lists all scan results (admin only - cookie auth).
 */
export async function GET(req: NextRequest) {
  try {
    const cookieAuth = req.cookies.get("admin_auth")?.value;

    if (cookieAuth !== serverEnv.ADMIN_PASSWORD) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const page = parseInt(req.nextUrl.searchParams.get("page") || "1");
    const limit = parseInt(req.nextUrl.searchParams.get("limit") || "20");
    const skip = (page - 1) * limit;

    const [results, total] = await Promise.all([
      prisma.scanResult.findMany({
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.scanResult.count(),
    ]);

    return NextResponse.json({
      success: true,
      data: results,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error("Scan results list error:", error);

    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
