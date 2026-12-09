import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { generations, type RecipeRecord } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await db
      .select()
      .from(generations)
      .orderBy(desc(generations.createdAt))
      .limit(12);
    return NextResponse.json({ ok: true, items: rows });
  } catch (e) {
    console.error("[history] GET failed:", e);
    return NextResponse.json({ ok: false, items: [], error: "История временно недоступна" }, { status: 200 });
  }
}

interface HistoryPostBody {
  mode?: string;
  text?: string;
  basics?: unknown;
  hasImage?: boolean;
  detected?: unknown;
  recipes?: unknown;
}

function stringArray(value: unknown, max = 30): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item ?? "").trim()).filter(Boolean).slice(0, max);
}

export async function POST(req: NextRequest) {
  let body: HistoryPostBody;
  try {
    body = (await req.json()) as HistoryPostBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Некорректный JSON истории" }, { status: 400 });
  }

  const mode = body.mode === "store" ? "store" : "home";
  const text = String(body.text ?? "").trim().slice(0, 600);
  const basics = stringArray(body.basics, 30);
  const detected = stringArray(body.detected, 10);
  const recipes = (Array.isArray(body.recipes) ? body.recipes.slice(0, 3) : []) as RecipeRecord[];

  if (!recipes.length || recipes.some((r) => !r || typeof r.title !== "string" || !Array.isArray(r.steps))) {
    return NextResponse.json({ ok: false, error: "Нет корректных рецептов для сохранения" }, { status: 400 });
  }

  try {
    const [row] = await db
      .insert(generations)
      .values({
        mode,
        inputText: text,
        basics,
        hasImage: Boolean(body.hasImage),
        detected,
        recipes,
      })
      .returning({ id: generations.id });

    return NextResponse.json({ ok: true, id: row?.id ?? null });
  } catch (e) {
    console.error("[history] POST failed:", e);
    return NextResponse.json({ ok: false, error: "Не удалось сохранить историю" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const idParam = req.nextUrl.searchParams.get("id");
    const id = idParam ? Number(idParam) : NaN;
    if (!Number.isFinite(id)) {
      return NextResponse.json({ ok: false, error: "Не указан id записи" }, { status: 400 });
    }
    await db.delete(generations).where(eq(generations.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[history] DELETE failed:", e);
    return NextResponse.json({ ok: false, error: "Не удалось удалить запись" }, { status: 500 });
  }
}
