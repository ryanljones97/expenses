// Pure validation for the expense form.
import { parseCents } from './money.js';
import { isISODate } from './totals.js';

/**
 * input: raw form strings { amount, description, date, categoryId, note }.
 * Returns { expense } (without id) or { errors: {field: message} }.
 */
export function validateExpense(input, categories) {
  const errors = {};

  const amountCents = parseCents(input.amount);
  if (amountCents == null) errors.amount = 'Enter an amount like 12.34';
  else if (amountCents <= 0) errors.amount = 'Amount must be more than $0.00';

  const description = String(input.description ?? '').trim();
  if (!description) errors.description = 'Add a short description';

  if (!isISODate(input.date)) errors.date = 'Pick a valid date';

  if (!categories.some((c) => c.id === input.categoryId)) errors.categoryId = 'Pick a category';

  if (Object.keys(errors).length) return { errors };

  return {
    expense: {
      amountCents,
      description,
      date: input.date,
      categoryId: input.categoryId,
      note: String(input.note ?? '').trim(),
    },
  };
}

/** input: { name, amount, categoryId }. Returns { fixed } or { errors }. */
export function validateFixed(input, categories) {
  const errors = {};
  const amountCents = parseCents(input.amount);
  if (amountCents == null) errors.amount = 'Enter an amount like 15.99';
  else if (amountCents <= 0) errors.amount = 'Amount must be more than $0.00';
  const name = String(input.name ?? '').trim();
  if (!name) errors.name = 'Add a name, e.g. Netflix';
  if (!categories.some((c) => c.id === input.categoryId)) errors.categoryId = 'Pick a category';
  if (Object.keys(errors).length) return { errors };
  return { fixed: { name, amountCents, categoryId: input.categoryId } };
}

/**
 * Extra (one-off) income. input: { amount, description, date, note, categoryId }.
 * A categoryId makes it a refund/return that lowers that category's spending.
 * Returns { income } or { errors }.
 */
export function validateIncome(input, categories = []) {
  const errors = {};
  const amountCents = parseCents(input.amount);
  if (amountCents == null) errors.amount = 'Enter an amount like 250.00';
  else if (amountCents <= 0) errors.amount = 'Amount must be more than $0.00';
  const description = String(input.description ?? '').trim();
  if (!description) errors.description = 'Where is it from? e.g. Tax refund';
  if (!isISODate(input.date)) errors.date = 'Pick a valid date';
  const categoryId = input.categoryId || null;
  if (categoryId && !categories.some((c) => c.id === categoryId)) errors.categoryId = 'Pick a category';
  if (Object.keys(errors).length) return { errors };
  return { income: { amountCents, description, date: input.date, note: String(input.note ?? '').trim(), categoryId } };
}
