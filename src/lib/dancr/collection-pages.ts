type Page<T> = { data: T[] | null; error: unknown; count: number | null };

const PAGE_SIZE = 200;

function changed(): never {
  throw new Error("Collection changed while loading. Please refresh.");
}

// One request is already a consistent read. For longer lists, verify the
// ordered identities again before returning the newer values. A count alone
// misses an insertion and deletion that cancel each other out.
export async function collectionPages<T>(
  read: (from: number, to: number, options: { count?: "exact" }) => PromiseLike<Page<T>>,
  identity: (row: T) => unknown = row => row,
) {
  async function collect(expected?: unknown[]) {
    const rows: T[] = [];
    const keys = new Set<unknown>();
    let total: number | null = null;
    let pages = 0;
    do {
      const { data, error, count } = await read(rows.length, rows.length + PAGE_SIZE - 1, pages ? {} : { count: "exact" });
      if (error) throw error;
      if (pages === 0) total = count;
      pages++;
      if (!data?.length) {
        if (total != null && rows.length < total) changed();
        break;
      }
      for (const row of data) {
        const key = identity(row);
        if (keys.has(key) || (expected && expected[rows.length] !== key)) changed();
        keys.add(key);
        rows.push(row);
      }
      if (total != null && rows.length > total) changed();
      if (total == null && data.length < PAGE_SIZE) break;
    } while (total == null || rows.length < total);
    if (expected && rows.length !== expected.length) changed();
    return { rows, keys, pages };
  }

  const first = await collect();
  if (first.pages === 1) return first.rows;
  return (await collect([...first.keys])).rows;
}
