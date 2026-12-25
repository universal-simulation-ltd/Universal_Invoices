// Bank rows are stored as plain { label, value } pairs with no id (the Hub
// reads the same shape), so the form keeps its own key per row beside them. A
// row that moves then keeps its boxes, its focus and its place in a drag. The
// keys are never saved.

/** `count` keys: the ones held, then new numbers above the highest of them. */
export function rowKeys(held: readonly string[], count: number): string[] {
  const keys = held.slice(0, count);
  let next = held.reduce((max, k) => Math.max(max, Number(k)), -1) + 1;
  while (keys.length < count) keys.push(String(next++));
  return keys;
}

/** The rows in the order of `order` (a list of keys; unknown ones are ignored). */
export function orderRows<T>(rows: readonly T[], keys: readonly string[], order: readonly string[]): T[] {
  return order
    .map((k) => keys.indexOf(k))
    .filter((i) => i >= 0)
    .map((i) => rows[i]);
}
