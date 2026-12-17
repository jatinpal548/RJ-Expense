import { describe, it, expect } from 'vitest';
import { parsePaymentScreenshot, parseReceipt } from '../src/ocrParser';

const L = (...t: (string | [string, number])[]) => t.map((x) => (Array.isArray(x) ? { text: x[0], height: x[1] } : { text: x, height: 20 }));

describe('payment screenshot OCR parsing (synthetic samples)', () => {
  it('UPI success screen', () => {
    const r = parsePaymentScreenshot(L(['₹2,500', 80], 'Paid to', 'RAMESH KUMAR', 'ramesh.k@oksbi', 'Payment successful', '16 Dec 2026, 10:42 am', 'UPI transaction ID', '634512987654', 'Available balance ₹12,430.55'));
    expect(r.amountPaise).toBe(250000);
    expect(r.status).toBe('success');
    expect(r.reference).toBe('634512987654');
    expect(r.receiver).toBe('RAMESH KUMAR');
    expect(r.method).toBe('upi');
    expect(r.date).toBe('2026-12-16');
  });
  it('failed payment is flagged', () => {
    const r = parsePaymentScreenshot(L(['₹500', 80], 'Payment failed', 'UTR: 123456789012'));
    expect(r.status).toBe('failed');
  });
  it('"unsuccessful" is not success', () => {
    expect(parsePaymentScreenshot(L('Transaction unsuccessful', '₹100')).status).toBe('failed');
  });
  it('pending', () => {
    expect(parsePaymentScreenshot(L('Payment pending', '₹100')).status).toBe('pending');
  });
  it('balance and fee are not taken as amount', () => {
    const r = parsePaymentScreenshot(L('Balance ₹9,000', 'Convenience fee ₹10', 'Amount paid ₹1,000'));
    expect(r.amountPaise).toBe(100000);
  });
  it('two equally plausible amounts → ambiguous, no amount', () => {
    const r = parsePaymentScreenshot(L('₹1,000', '₹2,000'));
    expect(r.amountAmbiguous).toBe(true);
    expect(r.amountPaise).toBeNull();
  });
  it('missing values remain null, not zero', () => {
    const r = parsePaymentScreenshot(L('Hello'));
    expect(r.amountPaise).toBeNull();
    expect(r.date).toBeNull();
    expect(r.reference).toBeNull();
    expect(r.status).toBe('unclear');
  });
  it('receipt total', () => {
    const r = parseReceipt(L('Sharma Dhaba', 'Thali 2 x 120.00', 'Tea 20.00', 'Grand Total ₹260.00', 'Date: 15/12/2026'));
    expect(r.amountPaise).toBe(26000);
    expect(r.date).toBe('2026-12-15');
  });
});

describe('status priority and OCR noise', () => {
  it('failed outranks "if debited" and "paid to"', () => {
    expect(parsePaymentScreenshot(L('Payment Failed', '₹600', 'Money will be refunded if debited')).status).toBe('failed');
    expect(parsePaymentScreenshot(L('Payment Pending', '₹3,000', 'Paid to Verma')).status).toBe('pending');
    expect(parsePaymentScreenshot(L('Paid to Ravi', '₹100')).status).toBe('unclear');
  });
  it('reads ₹ misread as % or F and noisy date separators', () => {
    expect(parsePaymentScreenshot(L(['%600', 80], 'Completed')).amountPaise).toBe(60000);
    expect(parseReceipt(L('Total Rs. 440', 'Date 11-12:2026')).date).toBe('2026-12-11');
  });
});
