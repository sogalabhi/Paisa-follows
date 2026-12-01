import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/supabase/session";
import { loadGroup } from "@/lib/data/group";
import { searchAllExpenses } from "@/lib/data/history";
import { parseHistoryParams } from "@/lib/history/filters";
import { buildExpensesCsv, exportFileName } from "@/lib/export/csv";
import { todayIST } from "@/lib/format";
import { logServerError } from "@/lib/errors";
import { uuidSchema } from "@/lib/validation/schemas";

/**
 * GET /groups/:id/export?<history filters> -> CSV of the filtered expenses.
 * The viewer must be an active member (loadGroup and the RPC both enforce it); someone else's personal
 * expenses are never in the result because the database never returns them.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await ctx.params;
  if (!uuidSchema.safeParse(groupId).success) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return new NextResponse("Please sign in again.", { status: 401 });

  try {
    const bundle = await loadGroup(supabase, groupId, user.id);
    if (!bundle) return new NextResponse("Not found", { status: 404 });
    const filters = parseHistoryParams(Object.fromEntries(req.nextUrl.searchParams));
    const { rows } = await searchAllExpenses(supabase, groupId, filters);
    const csv = buildExpensesCsv(
      rows,
      bundle.members.map((m) => ({ userId: m.userId, name: m.fullName, username: m.username })),
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${exportFileName(bundle.group.name, todayIST())}"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    logServerError("export.csv", error);
    return new NextResponse("We couldn't create the export. Please try again.", { status: 500 });
  }
}
