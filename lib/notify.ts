import serverEnv from "@/utils/serverEnv";

interface ScanNotification {
  newCount: number;
  expiredCount: number;
  totalScanned: number;
  failedSources?: string[];
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Sends a scan summary to Telegram. Silently no-ops when Telegram is not
 * configured so the scan pipeline never fails because of notifications.
 */
export async function notifyScanResult({
  newCount,
  expiredCount,
  totalScanned,
  failedSources = [],
}: ScanNotification): Promise<void> {
  const token = serverEnv.TELEGRAM_BOT_TOKEN;
  const chatId = serverEnv.TELEGRAM_CHAT_ID;

  if (!token || !chatId) return;

  const lines = [
    "<b>Reward Radar scan complete</b>",
    `Sources scanned: ${totalScanned}`,
    `New rewards: ${newCount}`,
    `Possibly expired: ${expiredCount}`,
  ];

  if (failedSources.length > 0) {
    lines.push(
      `Failed sources: ${failedSources.length}\n${failedSources
        .slice(0, 8)
        .map((source) => `• ${escapeHtml(source)}`)
        .join("\n")}`,
    );
  }

  const baseUrl = serverEnv.NEXT_PUBLIC_URL.replace(/\/$/, "");
  if (baseUrl) {
    lines.push(
      `\n<a href="${baseUrl}/admin/scan-results">Review in admin →</a>`,
    );
  }

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
  } catch (error) {
    console.error("Telegram notification failed:", error);
  }
}
