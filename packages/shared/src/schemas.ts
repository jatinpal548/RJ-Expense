import { z } from 'zod';
import { isBusinessDate } from './dates';
import { MAX_PAISE } from './money';

export const paiseSchema = z.number().int().positive().max(MAX_PAISE);
export const businessDateSchema = z.string().refine(isBusinessDate, 'invalid_date');
export const paymentMethodSchema = z.enum(['upi', 'bank', 'cash', 'other']);
export const uuidSchema = z.string().uuid();

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_.]{2,31}$/, 'invalid_username');

export const passwordSchema = z.string().min(8, 'password_too_short').max(72);

export const attachmentInputSchema = z.object({
  id: uuidSchema,
  path: z.string().min(3).max(300),
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  size: z.number().int().positive().max(10 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

export const expenseInputSchema = z
  .object({
    id: uuidSchema,
    siteId: uuidSchema,
    categoryId: z.string().min(1).max(40),
    amountPaise: paiseSchema,
    advancePaise: z.number().int().min(0),
    personalPaise: z.number().int().min(0),
    businessDate: businessDateSchema,
    paymentMethod: paymentMethodSchema,
    note: z.string().max(500).optional().nullable(),
    noBill: z.boolean().default(false),
    supersedes: uuidSchema.optional().nullable(),
    attachments: z.array(attachmentInputSchema).max(5).default([]),
  })
  .refine((v) => v.advancePaise + v.personalPaise === v.amountPaise, { message: 'allocation_mismatch', path: ['advancePaise'] });

export type ExpenseInput = z.infer<typeof expenseInputSchema>;
export type AttachmentInput = z.infer<typeof attachmentInputSchema>;

export const advanceInputSchema = z.object({
  id: uuidSchema,
  workerId: uuidSchema,
  siteId: uuidSchema,
  amountPaise: paiseSchema,
  businessDate: businessDateSchema,
  paymentMethod: paymentMethodSchema,
  reference: z.string().trim().max(40).optional().nullable(),
  note: z.string().max(500).optional().nullable(),
  attachments: z.array(attachmentInputSchema).max(5).default([]),
});
export type AdvanceInput = z.infer<typeof advanceInputSchema>;
