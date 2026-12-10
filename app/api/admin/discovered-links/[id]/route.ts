import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import serverEnv from "@/utils/serverEnv";

export const dynamic = "force-dynamic";

const VALID_STATUSES = ["NEW", "APPROVED", "IGNORED"] as const;

/**
 * PATCH /api/admin/discovered-links/[id]
 *
 * Updates the review status of a discovered reward candidate.
 * Requires cookie-based admin auth.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const cookieAuth = req.cookies.get("admin_auth")?.value;

    if (cookieAuth !== serverEnv.ADMIN_PASSWORD) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 },
      );
    }

    const { id } = await params;
    const body = await req.json();
    const status = body?.status;

    if (
      typeof status !== "string" ||
      !(VALID_STATUSES as readonly string[]).includes(status)
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid status" },
        { status: 400 },
      );
    }

    const updated = await prisma.discoveredLink.update({
      where: { id },
      data: { status: status as "NEW" | "APPROVED" | "IGNORED" },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error("Update discovered link error:", error);

    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
