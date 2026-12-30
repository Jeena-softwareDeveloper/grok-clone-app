import { z } from "zod";

/** Razorpay caps a list page at 100. */
const PAGE = 100;
/** Stop rather than treat a longer merchant history as fully read. */
const PAGES = 50;

const listResponseSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item).default([]) });

/** Walks every Razorpay list page. The first page asks only for `count`. */
export async function listRazorpayPages<T>(
  get: (path: string) => Promise<unknown>,
  path: string,
  item: z.ZodType<T>,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 0; page < PAGES; page += 1) {
    const skip = page * PAGE;
    const query = skip === 0 ? `count=${PAGE}` : `count=${PAGE}&skip=${skip}`;
    const join = path.includes("?") ? "&" : "?";
    const body = listResponseSchema(item).parse(await get(`${path}${join}${query}`));
    items.push(...body.items);
    if (body.items.length < PAGE) return items;
  }
  throw new Error("Razorpay list is longer than this sync reads");
}
