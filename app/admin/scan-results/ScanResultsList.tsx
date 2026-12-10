"use client";

import { useMemo, useState } from "react";
import type { ScanResult } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  CheckCircle2,
  XCircle,
  Clock,
  ExternalLink,
  AlertTriangle,
  Trash2,
  Plus,
  FileText,
  EyeOff,
  BadgeCheck,
} from "lucide-react";
import Link from "next/link";
import { TEMPLATES } from "@/lib/rewardTemplates";

interface ScanResultsListProps {
  results: ScanResult[];
}

type ReviewFilter = "NEW" | "REVIEWED" | "ALL";

type ExpandedResult = {
  summary: Record<string, unknown>;
  missingRewards: Record<string, unknown>[];
  expiredRewards: Record<string, unknown>[];
  matches: Record<string, unknown>[];
  rawOutput: Record<string, unknown>;
};

export function ScanResultsList({ results }: ScanResultsListProps) {
  const [items, setItems] = useState<ScanResult[]>(results);
  const [filter, setFilter] = useState<ReviewFilter>("NEW");
  const [ignoredIds, setIgnoredIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      NEW: items.filter((item) => item.reviewStatus === "NEW").length,
      REVIEWED: items.filter((item) => item.reviewStatus === "REVIEWED").length,
      ALL: items.length,
    }),
    [items],
  );

  const visibleItems = useMemo(
    () =>
      filter === "ALL"
        ? items
        : items.filter((item) => item.reviewStatus === filter),
    [items, filter],
  );

  const markReviewed = async (id: string) => {
    setBusy(id);
    try {
      const response = await fetch(`/api/admin/scan-results/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewStatus: "REVIEWED" }),
      });
      if (!response.ok) throw new Error("Failed to update");
      setItems((current) =>
        current.map((item) =>
          item.id === id ? { ...item, reviewStatus: "REVIEWED" } : item,
        ),
      );
    } catch {
      alert("Failed to mark as reviewed");
    } finally {
      setBusy(null);
    }
  };

  const ignoreCandidate = async (id: string) => {
    setBusy(id);
    try {
      const response = await fetch(`/api/admin/discovered-links/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "IGNORED" }),
      });
      if (!response.ok) throw new Error("Failed to ignore");
      setIgnoredIds((current) => new Set(current).add(id));
    } catch {
      alert("Failed to ignore candidate");
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this scan result?")) return;
    setBusy(id);
    try {
      await fetch(`/api/admin/scan-results/${id}`, { method: "DELETE" });
      window.location.reload();
    } catch {
      alert("Failed to delete");
    } finally {
      setBusy(null);
    }
  };

  if (items.length === 0) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <Clock className="w-12 h-12 mx-auto mb-4 opacity-50" />
        <p className="text-lg">No scan results yet.</p>
        <p className="text-sm">
          Run the scanner to POST results to{" "}
          <code className="bg-muted px-1 py-0.5 rounded text-xs">
            POST /api/admin/scan-results
          </code>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(["NEW", "REVIEWED", "ALL"] as ReviewFilter[]).map((value) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? "default" : "outline"}
            onClick={() => setFilter(value)}
          >
            {value === "NEW"
              ? "Needs review"
              : value === "REVIEWED"
                ? "Reviewed"
                : "All"}
            <span className="ml-2 text-xs opacity-70">{counts[value]}</span>
          </Button>
        ))}
      </div>

      {visibleItems.length === 0 && (
        <div className="text-center py-12 text-muted-foreground">
          <CheckCircle2 className="w-12 h-12 mx-auto mb-4 opacity-50" />
          <p className="text-lg">Nothing to review here.</p>
        </div>
      )}

      {visibleItems.map((result) => {
        const summary = (result.summary as ExpandedResult["summary"]) || {};
        const missingRewards =
          (result.missingRewards as ExpandedResult["missingRewards"]) || [];
        const expiredRewards =
          (result.expiredRewards as ExpandedResult["expiredRewards"]) || [];
        const matches = (result.matches as ExpandedResult["matches"]) || [];

        return (
          <Card key={result.id} className="overflow-hidden">
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base">Scan Results</CardTitle>
                    {result.status === "COMPLETED" && (
                      <Badge variant="default" className="bg-green-600">
                        <CheckCircle2 className="w-3 h-3 mr-1" />
                        Completed
                      </Badge>
                    )}
                    {result.status === "FAILED" && (
                      <Badge variant="destructive">
                        <XCircle className="w-3 h-3 mr-1" />
                        Failed
                      </Badge>
                    )}
                    {result.status === "PENDING" && (
                      <Badge variant="secondary">
                        <Clock className="w-3 h-3 mr-1" />
                        Pending
                      </Badge>
                    )}
                    {result.reviewStatus === "NEW" ? (
                      <Badge className="bg-amber-500 text-white">
                        <AlertTriangle className="w-3 h-3 mr-1" />
                        Needs review
                      </Badge>
                    ) : (
                      <Badge variant="outline">
                        <BadgeCheck className="w-3 h-3 mr-1" />
                        Reviewed
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {new Date(result.createdAt).toLocaleString()}
                    {result.platformSlug && (
                      <>
                        {" "}
                        — Platform:{" "}
                        <span className="font-medium">
                          {result.platformSlug}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {result.reviewStatus === "NEW" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => markReviewed(result.id)}
                      disabled={busy === result.id}
                    >
                      <BadgeCheck className="w-4 h-4 mr-1" />
                      Mark reviewed
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleDelete(result.id)}
                    disabled={busy === result.id}
                    className="text-red-500 hover:text-red-700"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pb-3">
              {summary && Object.keys(summary).length > 0 && (
                <div className="flex flex-wrap gap-3 mb-3">
                  {typeof summary.urlsScanned === "number" && (
                    <StatBadge
                      label="URLs Scanned"
                      value={summary.urlsScanned}
                    />
                  )}
                  {typeof summary.totalFoundOnSource === "number" && (
                    <StatBadge
                      label="Found on Source"
                      value={summary.totalFoundOnSource}
                    />
                  )}
                  {typeof summary.totalInMyData === "number" && (
                    <StatBadge label="In DB" value={summary.totalInMyData} />
                  )}
                  {typeof summary.missingCount === "number" && (
                    <StatBadge
                      label="New"
                      value={summary.missingCount}
                      variant="warning"
                    />
                  )}
                  {typeof summary.possiblyExpiredCount === "number" && (
                    <StatBadge
                      label="Expired"
                      value={summary.possiblyExpiredCount}
                      variant="danger"
                    />
                  )}
                  {typeof summary.ignoredCount === "number" &&
                    summary.ignoredCount > 0 && (
                      <StatBadge
                        label="Ignored"
                        value={summary.ignoredCount}
                      />
                    )}
                </div>
              )}

              {result.sourceUrls && result.sourceUrls.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-muted-foreground mb-1">Sources:</p>
                  <div className="flex flex-wrap gap-2">
                    {result.sourceUrls.map((url, i) => (
                      <a
                        key={i}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-blue-600 hover:underline flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        {url.length > 50 ? url.slice(0, 50) + "..." : url}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <Separator className="my-3" />

              <DetailDialog
                summary={summary}
                missingRewards={missingRewards}
                expiredRewards={expiredRewards}
                matches={matches}
                sourceUrls={result.sourceUrls}
                error={result.error}
                ignoredIds={ignoredIds}
                busyId={busy}
                onIgnore={ignoreCandidate}
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function StatBadge({
  label,
  value,
  variant = "default",
}: {
  label: string;
  value: number;
  variant?: "default" | "warning" | "danger";
}) {
  const colorClass =
    variant === "danger"
      ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
      : variant === "warning"
        ? "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
        : "bg-muted text-muted-foreground";

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${colorClass}`}
    >
      {label}: <strong>{value}</strong>
    </span>
  );
}

function DetailDialog({
  summary,
  missingRewards,
  expiredRewards,
  matches,
  sourceUrls,
  error,
  ignoredIds,
  busyId,
  onIgnore,
}: {
  summary: Record<string, unknown>;
  missingRewards: Record<string, unknown>[];
  expiredRewards: Record<string, unknown>[];
  matches: Record<string, unknown>[];
  sourceUrls: string[];
  error: string | null;
  ignoredIds: Set<string>;
  busyId: string | null;
  onIgnore: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);

  const visibleMissing = missingRewards.filter((reward) => {
    const id = reward.discoveredLinkId;
    return typeof id !== "string" || !ignoredIds.has(id);
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          View Full Details
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle>Scan Result Details</DialogTitle>
        </DialogHeader>
        <ScrollArea className="h-full max-h-[60vh] pr-4">
          <div className="space-y-6">
            {error && (
              <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
                <p className="text-sm text-red-700 dark:text-red-400">
                  <AlertTriangle className="w-4 h-4 inline mr-1" />
                  {error}
                </p>
              </div>
            )}

            {visibleMissing.length > 0 && (
              <Section title={`Missing Rewards (${visibleMissing.length})`}>
                {visibleMissing.map((reward, i) => (
                  <RewardItem
                    key={i}
                    reward={reward}
                    type="missing"
                    busyId={busyId}
                    onIgnore={onIgnore}
                  />
                ))}
              </Section>
            )}

            {expiredRewards.length > 0 && (
              <Section
                title={`Possibly Expired Rewards (${expiredRewards.length})`}
              >
                {expiredRewards.map((r, i) => (
                  <RewardItem key={i} reward={r} type="expired" />
                ))}
              </Section>
            )}

            {matches.length > 0 && (
              <Section title={`Matches (${matches.length})`}>
                {matches.map((r, i) => (
                  <RewardItem key={i} reward={r} type="match" />
                ))}
              </Section>
            )}

            {sourceUrls.length > 0 && (
              <Section title="Sources">
                <div className="space-y-1">
                  {sourceUrls.map((url, i) => (
                    <a
                      key={i}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-xs text-blue-600 hover:underline"
                    >
                      {url}
                    </a>
                  ))}
                </div>
              </Section>
            )}

            {summary && Object.keys(summary).length > 0 && (
              <Section title="Summary">
                <pre className="text-xs bg-muted p-3 rounded-lg overflow-x-auto">
                  {JSON.stringify(summary, null, 2)}
                </pre>
              </Section>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h4 className="text-sm font-semibold mb-2">{title}</h4>
      {children}
    </div>
  );
}

function RewardItem({
  reward,
  type,
  busyId,
  onIgnore,
}: {
  reward: Record<string, unknown>;
  type: "missing" | "expired" | "match";
  busyId?: string | null;
  onIgnore?: (id: string) => void;
}) {
  const borderColor =
    type === "missing"
      ? "border-green-200 dark:border-green-800"
      : type === "expired"
        ? "border-red-200 dark:border-red-800"
        : "border-blue-200 dark:border-blue-800";

  const discoveredLinkId =
    typeof reward.discoveredLinkId === "string"
      ? reward.discoveredLinkId
      : undefined;

  let createUrl: string | undefined;
  if (type === "missing") {
    const title = String(reward.title ?? reward.rewardId ?? "");
    const slug = String(reward.suggestedSlug ?? reward.rewardId ?? "");
    const claimUrl = String(reward.claimLink ?? "");
    const platformName = String(reward.platform ?? reward.game ?? "");
    const params = new URLSearchParams();
    if (title) params.set("title", title);
    if (slug) params.set("slug", slug);
    if (claimUrl) params.set("claimUrl", claimUrl);
    if (platformName) params.set("platformName", platformName);
    if (discoveredLinkId) params.set("discoveredLinkId", discoveredLinkId);
    params.set("fromScan", "1");
    createUrl = `/admin/rewards/new?${params.toString()}`;
  }

  return (
    <div className={`p-3 mb-2 border rounded-lg bg-muted/30 ${borderColor}`}>
      {createUrl && (
        <div className="mb-2 space-y-2">
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              asChild
              className="text-green-700 border-green-400 hover:bg-green-50 dark:text-green-400 dark:border-green-700 dark:hover:bg-green-950 flex-1"
            >
              <Link href={createUrl}>
                <Plus className="w-3.5 h-3.5 mr-1" />
                Create as Reward (Blank)
              </Link>
            </Button>
            {discoveredLinkId && onIgnore && (
              <Button
                variant="outline"
                size="sm"
                className="text-muted-foreground"
                disabled={busyId === discoveredLinkId}
                onClick={() => onIgnore(discoveredLinkId)}
              >
                <EyeOff className="w-3.5 h-3.5 mr-1" />
                Ignore
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {TEMPLATES.filter((t) => t.id !== "NONE").map((template) => {
              const tParams = new URLSearchParams();
              const title = String(reward.title ?? reward.rewardId ?? "");
              const slug = String(
                reward.suggestedSlug ?? reward.rewardId ?? "",
              );
              const claimUrl = String(reward.claimLink ?? "");
              const platformName = String(reward.platform ?? reward.game ?? "");
              if (title) tParams.set("title", title);
              if (slug) tParams.set("slug", slug);
              if (claimUrl) tParams.set("claimUrl", claimUrl);
              if (platformName) tParams.set("platformName", platformName);
              if (discoveredLinkId)
                tParams.set("discoveredLinkId", discoveredLinkId);
              tParams.set("fromScan", "1");
              tParams.set("template", template.id);
              const tUrl = `/admin/rewards/new?${tParams.toString()}`;
              return (
                <Button
                  key={template.id}
                  variant="default"
                  size="sm"
                  asChild
                  className="text-xs"
                >
                  <Link href={tUrl}>
                    <FileText className="w-3 h-3 mr-1" />
                    {template.name}
                  </Link>
                </Button>
              );
            })}
          </div>
        </div>
      )}
      <pre className="text-xs overflow-x-auto whitespace-pre-wrap">
        {JSON.stringify(reward, null, 2)}
      </pre>
    </div>
  );
}
