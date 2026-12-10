const UUID_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function extractUuid(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(UUID_RE);
  return match ? match[0].toLowerCase() : null;
}

export function extractCodeFromUrl(
  value: string | null | undefined,
): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);

    for (const param of ["code", "voucher", "c"]) {
      const candidate = url.searchParams.get(param);
      if (candidate && candidate.trim().length >= 4) {
        return candidate.trim();
      }
    }
  } catch {
    // Not a URL; fall through.
  }

  return null;
}

/**
 * Builds a stable key used to dedupe discoveries and compare against existing
 * rewards. Returns null for generic links (e.g. store home pages) that should
 * never be treated as a specific reward.
 */
export function normalizeRewardKey(
  platformSlug: string | null | undefined,
  claimUrl?: string | null,
  code?: string | null,
): string | null {
  const slug = (platformSlug || "").trim().toLowerCase();
  if (!slug) return null;

  const explicitCode = code?.trim();
  if (explicitCode) {
    return `${slug}:code:${explicitCode.toUpperCase()}`;
  }

  const uuid = extractUuid(claimUrl);
  if (uuid) {
    return `${slug}:link:${uuid}`;
  }

  const urlCode = extractCodeFromUrl(claimUrl);
  if (urlCode) {
    return `${slug}:code:${urlCode.toUpperCase()}`;
  }

  const raw = claimUrl?.trim();
  if (raw && /^[A-Za-z0-9_-]{4,}$/.test(raw)) {
    return `${slug}:code:${raw.toUpperCase()}`;
  }

  return null;
}
