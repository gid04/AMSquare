// What one unit of a product or service costs, for the offerings table and invoices.
import { expect, test } from 'vitest';
import { hasPlans, periodSuffix, unitPrice } from '../utils/pricing';

const plans = [
  { id: 'p1', name: 'Basic', price: 1000, billingPeriod: 'Monthly' },
  { id: 'p2', name: 'Pro', price: 2500, billingPeriod: 'Yearly' },
];

test('a product synced from Kontar uses its own price', () => {
  const pa = { type: 'Product', price: 7500, source: 'kontar' };
  expect(hasPlans(pa)).toBe(false);
  expect(unitPrice(pa)).toEqual({ price: 7500, period: 'One-time' });
  expect(periodSuffix(unitPrice(pa).period)).toBe('unit');
  expect(hasPlans({ type: 'Product', price: 7500, plans: [] })).toBe(false);
});

test('a product with plans uses the chosen plan, else the first', () => {
  const p = { type: 'Product', price: 9, plans };
  expect(hasPlans(p)).toBe(true);
  expect(unitPrice(p).price).toBe(1000);
  expect(unitPrice(p, 'p2')).toMatchObject({ price: 2500, period: 'Yearly', plan: { name: 'Pro' } });
  expect(unitPrice(p, 'missing').price).toBe(1000);
});

test('a service uses its price and billing frequency', () => {
  expect(unitPrice({ type: 'Service', price: 300, frequency: 'Hourly' })).toEqual({ price: 300, period: 'Hourly' });
  expect(periodSuffix('Hourly')).toBe('hr');
  expect(periodSuffix('Monthly')).toBe('mo');
  expect(unitPrice({ type: 'Service' }).price).toBe(0);
  expect(unitPrice(undefined).price).toBe(0);
});
