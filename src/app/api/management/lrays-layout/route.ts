import { createHash, timingSafeEqual } from "node:crypto";
import { getCorpusSnapshot, saveLRaysPublicLayout } from "@/lib/db";
import { OWNER_PREVIEW_PLACE_ID, ownerDishKey, parsePublicOwnerLayout } from "@/lib/ownerPresentation";

export async function PUT(request: Request) {
  const json = (body: object, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  const configured = process.env.LRAYS_LAYOUT_KEY_SHA256;
  if (!configured || !/^[a-f0-9]{64}$/.test(configured)) return json({ error: "Public publishing is unavailable." }, 503);
  const auth = request.headers.get("authorization") ?? "";
  if (!/^Bearer [a-f0-9]{64}$/.test(auth) ||
      !timingSafeEqual(createHash("sha256").update(auth.slice(7)).digest(), Buffer.from(configured, "hex"))) {
    return json({ error: "Enter the private LRay’s publishing key." }, 401);
  }
  const body = await request.text();
  if (body.length > 60000) return json({ error: "Layout is too large." }, 413);
  let value: unknown;
  try { value = JSON.parse(body); } catch { return json({ error: "Invalid layout." }, 400); }
  const layout = parsePublicOwnerLayout(value);
  if (!layout) return json({ error: "Invalid layout." }, 400);
  try {
    const corpus = await getCorpusSnapshot(OWNER_PREVIEW_PLACE_ID);
    if (!corpus?.photos.length) return json({ error: "Could not verify the current photo list. Try again." }, 503);
    const valid = new Set(corpus.photos.map(ownerDishKey));
    if (layout.order.some((key) => !valid.has(key))) {
      return json({ error: "The photo list changed. Refresh before publishing." }, 409);
    }
    await saveLRaysPublicLayout(layout);
    return json({ layout });
  } catch {
    console.error("[lrays-layout] Could not publish layout");
    return json({ error: "Layout could not be published. Try again." }, 503);
  }
}
