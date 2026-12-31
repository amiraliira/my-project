import { api, post, put } from './api';
import type { WorkOrder } from './types';

interface SaveOptions {
 previous?: WorkOrder;
 createKey: string;
 submit: boolean;
 remember: (order: WorkOrder) => void;
 saved: () => void;
}

export async function saveOrder(payload: object, { previous, createKey, submit, remember, saved }: SaveOptions) {
 const draft = previous
  ? await put<WorkOrder>('/orders/' + previous.id, payload)
  : await post<WorkOrder>('/orders', payload, { 'X-Idempotency-Key': createKey });
 // A retry must edit this draft even when submission and the recovery read both fail.
 remember(draft);
 try {
  if (!submit) return { submitted: undefined, recovered: false };
  const submitted = await post<WorkOrder>('/orders/' + draft.id + '/submit', { version: draft.version });
  return { submitted, recovered: false };
 } catch (error) {
  const current = await api<WorkOrder>('/orders/' + draft.id).catch(() => undefined);
  if (!current) throw error;
  remember(current);
  if (['draft', 'returned'].includes(current.status)) throw error;
  return { submitted: current, recovered: true };
 } finally {
  // The write succeeded. Refresh once, after the final state is known.
  saved();
 }
}
