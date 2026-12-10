import { cookies } from "next/headers";
import Link from "next/link";
import type { ScanResult } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import serverEnv from "@/utils/serverEnv";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Radar,
} from "lucide-react";

export const dynamic = "force-dynamic";

function numberOf(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
}

interface PlatformRadarEntry {
  slug: string;
  latest: ScanResult;
  newCount: number;
  expiredCount: number;
  ignoredCount: number;
  failedSources: string[];
  pending: number;
}

export default async function RadarPage() {
  const cookieStore = await cookies();
  const auth = cookieStore.get("admin_auth")?.value;

  if (auth !== serverEnv.ADMIN_PASSWORD) {
    return <AdminLoginForm />;
  }

  const [results, pendingLinks, totalScans] = await Promise.all([
    prisma.scanResult.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.discoveredLink.findMany({
      where: { status: "NEW" },
      select: { platformSlug: true },
      take: 1000,
    }),
    prisma.scanResult.count(),
  ]);

  const pendingByPlatform = new Map<string, number>();
  for (const link of pendingLinks) {
    const key = link.platformSlug || "unknown";
    pendingByPlatform.set(key, (pendingByPlatform.get(key) ?? 0) + 1);
  }

  const byPlatform = new Map<string, PlatformRadarEntry>();

  for (const result of results) {
    const slug = result.platformSlug || "all-platforms";
    if (byPlatform.has(slug)) continue;

    const summary = (result.summary as Record<string, unknown>) || {};

    byPlatform.set(slug, {
      slug,
      latest: result,
      newCount: numberOf(summary.missingCount),
      expiredCount: numberOf(summary.possiblyExpiredCount),
      ignoredCount: numberOf(summary.ignoredCount),
      failedSources: stringArray(summary.failedSources),
      pending: pendingByPlatform.get(slug) ?? 0,
    });
  }

  const entries = [...byPlatform.values()];
  const totalPending = pendingLinks.length;

  return (
    <div className="space-y-6 max-w-6xl mx-auto py-8 px-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Radar className="w-7 h-7 text-primary" />
            <h2 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
              Reward Radar
            </h2>
          </div>
          <p className="text-muted-foreground mt-1">
            Source scan health and new reward candidates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={totalPending > 0 ? "default" : "secondary"}>
            {totalPending} pending candidate{totalPending === 1 ? "" : "s"}
          </Badge>
          <Button asChild variant="outline">
            <Link href="/admin/scan-results" prefetch={false}>
              Open review inbox
              <ArrowRight className="w-4 h-4 ml-2" />
            </Link>
          </Button>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="text-center py-16 text-muted-foreground">
          <Clock className="w-12 h-12 mx-auto mb-4 opacity-50" />
          <p className="text-lg">No scans yet.</p>
          <p className="text-sm">
            Run the scanner on your server to start populating the radar.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {entries.map((entry) => (
            <Card key={entry.slug}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="text-base font-semibold">
                    {entry.slug}
                  </CardTitle>
                  {entry.latest.status === "COMPLETED" ? (
                    <Badge variant="default" className="bg-green-600">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      OK
                    </Badge>
                  ) : entry.latest.status === "FAILED" ? (
                    <Badge variant="destructive">
                      <AlertTriangle className="w-3 h-3 mr-1" />
                      Failed
                    </Badge>
                  ) : (
                    <Badge variant="secondary">
                      <Clock className="w-3 h-3 mr-1" />
                      Pending
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Last scan{" "}
                  {new Date(entry.latest.createdAt).toLocaleString()}
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <RadarStat
                    label="New"
                    value={entry.newCount}
                    tone="warning"
                  />
                  <RadarStat
                    label="Expired"
                    value={entry.expiredCount}
                    tone="danger"
                  />
                  <RadarStat label="Pending" value={entry.pending} />
                </div>

                {entry.ignoredCount > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {entry.ignoredCount} ignored candidate
                    {entry.ignoredCount === 1 ? "" : "s"} in this scan.
                  </p>
                )}

                {entry.failedSources.length > 0 && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-400">
                    <p className="font-medium mb-1">
                      Failed sources ({entry.failedSources.length})
                    </p>
                    <ul className="space-y-0.5">
                      {entry.failedSources.slice(0, 4).map((source) => (
                        <li key={source} className="truncate">
                          {source}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <Button asChild variant="secondary" size="sm" className="w-full">
                  <Link href="/admin/scan-results" prefetch={false}>
                    Open scan results
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Showing the latest result per platform from the last {results.length}{" "}
        scans ({totalScans} total).
      </p>
    </div>
  );
}

function RadarStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "warning" | "danger";
}) {
  const toneClass =
    tone === "danger"
      ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
      : tone === "warning"
        ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
        : "bg-muted text-muted-foreground";

  return (
    <div className={`rounded-lg px-2 py-2 ${toneClass}`}>
      <div className="text-lg font-bold leading-none">{value}</div>
      <div className="text-[11px] mt-1">{label}</div>
    </div>
  );
}
