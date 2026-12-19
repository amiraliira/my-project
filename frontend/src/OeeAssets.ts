/** Bound selected-ID requests by both catalog page size and URL length. */
export function assetBatches(ids: (string | null | undefined)[]): string[][] {
 const batches: string[][] = [];
 let batch: string[] = [];
 let length = 0;
 for (const id of new Set(ids)) {
  if (!id) continue;
  const encoded = encodeURIComponent(id).length;
  // A comma between IDs contributes three encoded bytes.
  if (batch.length && (batch.length === 100 || length + 3 + encoded > 1850)) {
   batches.push(batch);
   batch = [];
   length = 0;
  }
  length += (batch.length ? 3 : 0) + encoded;
  batch.push(id);
 }
 if (batch.length) batches.push(batch);
 return batches;
}
