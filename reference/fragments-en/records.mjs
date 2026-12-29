// 20 invented records, written before the measurement and not used for the table.
const ref = (kind, ns, id, name) => ({ kind, ns, id, ...(name ? { name } : {}) });
export default [
  [9, { kind: 'call', start: '2027-01-14T09:30:00+01:00', title: 'Budget review', participants: [ref('employee', 'hr', 'E-77')] }],
  [8, { goal: 'Check the invoice and answer the client', expected: 'A short letter', deadline: '2027-02-01', status: 'in_progress' }],
  [9, { kind: 'travel', start: '2027-03-08T06:45:00+01:00', end: '2027-03-10T21:10:00+01:00', tz: 'Europe/Vienna', title: 'Trip to the trade fair', place: 'Messe Wien, hall B' }],
  [2, { entities: [ref('product', 'erp', 'SKU-88213-XL', 'Garden hose 20 m'), ref('document', 'dms', 'INV-2027-00418')] }],
  [2, { entities: [ref('customer', 'crm', '7f0c2a9e-51b4-4e0e-9a63-0d2b6c1f8e55', 'Kováč & Syn s.r.o.')] }],
  [1, { topic: 'Late delivery of spare parts', role: 'support agent', domain: 'logistics' }],
  [1, { topic: 'Renewal', summary: 'The customer wants to extend the contract for two years, but asks for a lower price on support and a fixed response time. We promised to send an offer by Friday.' }],
  [3, { facts: [{ name: 'price', value: '349.90', currency: 'USD' }, { name: 'quantity', value: 40, unit: 'pcs' }, { name: 'delivery', value: '2027-02-10' }] }],
  [3, { facts: [{ name: 'temperature', value: '21.5', unit: 'C' }, { name: 'humidity', value: 48, unit: 'percent' }] }],
  [4, { category: 'complaint', labels: ['refund', 'second request'], priority: 'urgent' }],
  [4, { doc_class: 'purchase order', scheme: 'internal' }],
  [5, { rules: [{ kind: 'length', value: 'no more than five sentences' }, { kind: 'audience', value: 'people without technical knowledge' }] }],
  [5, { rules: [{ kind: 'confidentiality', value: 'do not mention the names of other customers' }] }],
  [6, { source: 'third_party', system: 'webshop', obtained_at: '2027-01-05T18:22:41+01:00', uri: 'https://shop.example.com/orders/118204' }],
  [6, { source: 'ai', system: 'call summary', obtained_at: '2027-01-05T18:22:41Z' }],
  [7, { relations: [{ from: { span: [0, 12] }, rel: 'replaces', to: ref('document', 'dms', 'CN-114') }] }],
  [8, { goal: 'Prepare the slides for the board meeting', deadline: '2027-04-19', status: 'open' }],
  [9, { kind: 'deadline', start: '2027-06-30', title: 'Tax return for the first half of the year' }],
  [10, { items: [{ type: 9, data: { kind: 'meeting', start: '2027-02-03T14:00:00+01:00', tz: 'Europe/Bratislava', place: 'Room 4' } }, { type: 4, data: { priority: 'high', labels: ['sales'] } }] }],
  [10, { items: [{ type: 1, data: { topic: 'Broken printer', role: 'customer' } }, { type: 8, data: { goal: 'Find out the serial number and order a new drum', status: 'open' } }, { type: 6, data: { source: 'user' } }] }],
];
