import { z } from "zod";

export const customerSchema = z.object({ id: z.string().min(1) });
export const planSchema = z.object({
  id: z.string().min(1),
  period: z.string().optional(),
  interval: z.number().int().optional(),
  item: z.object({ amount: z.number().int(), currency: z.string() }),
});
// Razorpay returns notes as [] when none were set, and as an object when they were.
const notesSchema = z.preprocess(
  (value) => (Array.isArray(value) || value == null ? {} : value),
  z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
);
export const subscriptionSchema = z.object({
  id: z.string().min(1),
  plan_id: z.string().optional(),
  customer_id: z.string().nullish(),
  status: z.string(),
  quantity: z.number().int().nullish(),
  current_start: z.number().int().nullish(),
  current_end: z.number().int().nullish(),
  charge_at: z.number().int().nullish(),
  ended_at: z.number().int().nullish(),
  // A pending change at the cycle end; this adapter only schedules cancellations.
  has_scheduled_changes: z.boolean().nullish(),
  created_at: z.number().int().optional(),
  short_url: z.string().nullish(),
  notes: notesSchema,
});
export const orderSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.string().optional(),
  notes: notesSchema,
});
export const invoiceSchema = z.object({
  id: z.string().min(1),
  customer_id: z.string().nullish(),
  subscription_id: z.string().nullish(),
  payment_id: z.string().nullish(),
  notes: notesSchema,
});
export const qrCodeSchema = z.object({
  id: z.string().min(1),
  image_url: z.string().url(),
  close_by: z.number().int().optional(),
  status: z.string().optional(),
});
export const paymentLinkSchema = z.object({
  id: z.string().min(1),
  short_url: z.string().min(1),
  amount: z.number().int().optional(),
  currency: z.string().optional(),
  status: z.string().optional(),
  notes: notesSchema,
});
export const paymentSchema = z.object({
  id: z.string().min(1),
  entity: z.string().optional(),
  amount: z.number().int().nonnegative(),
  amount_refunded: z.number().int().nonnegative().default(0),
  currency: z.string(),
  status: z.string(),
  order_id: z.string().nullish(),
  invoice_id: z.string().nullish(),
  customer_id: z.string().nullish(),
  created_at: z.number().int(),
  notes: notesSchema,
});
export const refundSchema = z.object({
  id: z.string().min(1),
  payment_id: z.string().optional(),
  amount: z.number().int().nonnegative(),
  status: z.string().optional(),
});
export const listResponseSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ items: z.array(item).default([]) });

export type Notes = z.infer<typeof notesSchema>;
export type Subscription = z.infer<typeof subscriptionSchema>;
export type Invoice = z.infer<typeof invoiceSchema>;
