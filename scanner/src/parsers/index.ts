import * as cheerio from "cheerio";
import type { ExtractedReward, ParserName } from "../types.js";

type CheerioAPI = cheerio.CheerioAPI;
type CheerioNode = cheerio.Cheerio<any>;

const NON_CODE_WORDS = new Set([
  "code",
  "codes",
  "copy",
  "copycode",
  "copy code",
  "new",
  "reward",
  "rewards",
  "redeem",
  "expired",
  "date",
  "added",
  "claim",
  "link",
  "here",
  "click",
  "active",
  "working",
]);

function tagName(node: unknown): string {
  const value = (node as { tagName?: string; name?: string } | null)?.tagName ??
    (node as { name?: string } | null)?.name;
  return typeof value === "string" ? value.toLowerCase() : "";
}

function textOf($el: CheerioNode): string {
  return $el.text().replace(/\s+/g, " ").trim();
}

function isHeading(tag: string): boolean {
  return /^h[1-4]$/.test(tag);
}

/**
 * Walks the document in order and stops as soon as an "expired" heading is
 * reached. Codes below that boundary must never be treated as active.
 */
function forEachBeforeExpired(
  $: CheerioAPI,
  callback: ($el: CheerioNode, tag: string) => void,
): void {
  $("body *").each((_, node) => {
    const $el = $(node) as CheerioNode;
    const tag = tagName(node);

    if (isHeading(tag) && /expired/i.test($el.text())) {
      return false;
    }

    callback($el, tag);
  });
}

function isCodeShape(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 4 || trimmed.length > 40) return false;
  return /^[A-Za-z0-9_-]+$/.test(trimmed);
}

/** Explicit codes (inside <strong>, clipboard inputs) may be mixed case. */
function isExplicitCode(value: string): boolean {
  const trimmed = value.trim();
  if (!isCodeShape(trimmed)) return false;
  if (!/[A-Za-z]/.test(trimmed)) return false;
  return !NON_CODE_WORDS.has(trimmed.toLowerCase());
}

/** Codes mined from prose must look like codes: digits or ALL CAPS. */
function looksLikeCode(value: string): boolean {
  const trimmed = value.trim();
  if (!isExplicitCode(trimmed)) return false;
  const hasDigit = /[0-9]/.test(trimmed);
  const isUpper = trimmed === trimmed.toUpperCase();
  return hasDigit || isUpper;
}

function firstCodeFromText(text: string): string | null {
  for (const token of text.split(/[\s|,;]+/)) {
    const cleaned = token.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9_-]+$/g, "");
    if (cleaned && looksLikeCode(cleaned)) return cleaned;
  }
  return null;
}

function cleanRemainder(value: string): string {
  return value
    .replace(/\(\s*NEW\s*\)/gi, " ")
    .replace(/\bNEW\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:|>\-–—]+|[\s:|<\-–—]+$/g, "")
    .trim();
}

function codeFromListItem(raw: string, strong: string): string | null {
  if (isExplicitCode(strong)) return strong;

  const code = firstCodeFromText(raw);
  if (!code) return null;

  // Step-by-step instructions can contain "10-digit" style tokens. Only trust
  // mined codes when the leading phrase is a single token (e.g. "CODE: ...").
  const leading = raw.split(/\s*[:|]\s*|\s+[-–—]\s+/)[0].trim();
  if (leading.split(/\s+/).length > 1) return null;

  return code;
}

function dedupe(rewards: ExtractedReward[]): ExtractedReward[] {
  const map = new Map<string, ExtractedReward>();

  for (const reward of rewards) {
    const key = (
      reward.code ||
      reward.claimLink ||
      reward.title ||
      ""
    ).toLowerCase();
    if (!key) continue;

    const existing = map.get(key);
    const existingIsBareCode =
      existing !== undefined &&
      existing.code !== undefined &&
      existing.title === existing.code;
    const currentIsBetter = reward.title !== reward.code;

    if (!existing || (existingIsBareCode && currentIsBetter)) {
      map.set(key, reward);
    }
  }

  return [...map.values()];
}

function parseBrawlnetwork($: CheerioAPI): ExtractedReward[] {
  const rewards: ExtractedReward[] = [];

  $(".card").each((_, node) => {
    const $card = $(node) as CheerioNode;
    if ($card.hasClass("expired")) return;

    const $button = $card.find("a.btn[href]").first();
    const href = ($button.attr("href") || "").trim();
    if (!href) return;
    if (/expired/i.test(textOf($button))) return;

    const name = textOf($card.find(".name").first());
    const addedDate = textOf($card.find(".date").first());

    rewards.push({
      title: name || href,
      claimLink: href,
      addedDate: addedDate || undefined,
      status: "active",
    });
  });

  return dedupe(rewards);
}

function parseBeebom($: CheerioAPI): ExtractedReward[] {
  const rewards: ExtractedReward[] = [];

  forEachBeforeExpired($, ($el, tag) => {
    if (tag === "table") {
      $el.find("tr").each((_, row) => {
        const $cells = $(row).find("td");
        if ($cells.length < 2) return;

        const rawCodeCell = textOf($cells.eq(0));
        const strongCode = textOf($cells.eq(0).find("strong").first());
        const code = isExplicitCode(strongCode)
          ? strongCode
          : firstCodeFromText(rawCodeCell);
        if (!code) return;

        const title = textOf($cells.eq(1)) || code;
        const addedDate =
          $cells.length > 2 ? textOf($cells.eq(2)) : "";
        const link =
          $cells.eq(0).find("a[href*='code=']").first().attr("href") ||
          $cells.eq(1).find("a[href*='code=']").first().attr("href") ||
          $cells.eq(0).find("a[href]").first().attr("href");

        rewards.push({
          title,
          code,
          claimLink: link?.trim() || undefined,
          addedDate: addedDate || undefined,
          status: "active",
        });
      });
      return;
    }

    if (tag === "ul") {
      $el.children("li").each((_, item) => {
        const $item = $(item);
        const $clean = $item.clone();
        $clean.find("button").remove();
        const raw = textOf($clean);
        if (!raw || raw.length > 200) return;

        const copyText = (
          $item.find("[data-copy-text]").first().attr("data-copy-text") || ""
        ).trim();
        const strong = textOf($item.find("strong").first());
        const code = isExplicitCode(copyText)
          ? copyText
          : codeFromListItem(raw, strong);
        if (!code) return;

        const remainder = cleanRemainder(raw.replace(code, ""));

        rewards.push({
          title: remainder || code,
          code,
          status: "active",
        });
      });
    }
  });

  return dedupe(rewards);
}

function parseGame8($: CheerioAPI): ExtractedReward[] {
  const rewards: ExtractedReward[] = [];

  forEachBeforeExpired($, ($el, tag) => {
    if (tag !== "input") return;

    const className = $el.attr("class") || "";
    if (!className.includes("a-clipboard__textInput")) return;

    const code = ($el.attr("value") || "").trim();
    if (!isExplicitCode(code)) return;

    const $cell = $el.closest("td");
    const link = ($cell.find("a[href*='code=']").first().attr("href") || "")
      .trim();
    const rewardNames = textOf($cell.next("td"));
    const cellText = textOf($cell);
    const addedDate =
      /Date Added\s*:?\s*([A-Za-z0-9/.,\s]+)/i.exec(cellText)?.[1]?.trim() ||
      undefined;

    rewards.push({
      title: rewardNames ? `${rewardNames} (${code})` : code,
      code,
      claimLink: link || undefined,
      addedDate,
      status: "active",
    });
  });

  return dedupe(rewards);
}

function parseListCodes($: CheerioAPI): ExtractedReward[] {
  const rewards: ExtractedReward[] = [];

  forEachBeforeExpired($, ($el, tag) => {
    if (tag === "table") {
      $el.find("tr").each((_, row) => {
        const $row = $(row);
        const $cells = $row.find("td");
        if ($cells.length < 1) return;

        const copyCode = (
          $row.find("[data-copy-code]").first().attr("data-copy-code") || ""
        ).trim();
        const strong = textOf($cells.eq(0).find("strong").first());
        const raw = textOf($cells.eq(0));

        const code = isExplicitCode(copyCode)
          ? copyCode
          : isExplicitCode(strong)
            ? strong
            : firstCodeFromText(raw);
        if (!code) return;

        const title = $cells.length > 1 ? textOf($cells.eq(1)) : "";

        rewards.push({
          title: title || code,
          code,
          status: "active",
        });
      });
      return;
    }

    if (tag === "ul") {
      $el.children("li").each((_, item) => {
        const $item = $(item);
        const $clean = $item.clone();
        $clean.find("button").remove();
        const raw = textOf($clean);
        if (!raw || raw.length > 80) return;

        const copyText = (
          $item.find("[data-copy-text]").first().attr("data-copy-text") || ""
        ).trim();
        const strong = textOf($item.find("strong").first());
        const code = isExplicitCode(copyText)
          ? copyText
          : codeFromListItem(raw, strong);
        if (!code) return;

        const remainder = cleanRemainder(raw.replace(code, ""));

        rewards.push({
          title: remainder || code,
          code,
          status: "active",
        });
      });
    }
  });

  return dedupe(rewards);
}

export function parseSource(
  parser: ParserName,
  html: string,
): ExtractedReward[] {
  const $ = cheerio.load(html);

  switch (parser) {
    case "brawlnetwork":
      return parseBrawlnetwork($);
    case "beebom":
      return parseBeebom($);
    case "game8":
      return parseGame8($);
    case "list-codes":
      return parseListCodes($);
  }
}
