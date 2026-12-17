type Page<T> = { data: T[] | null; error: unknown; count: number | null };

// Request an exact count only on page one. Advance by rows received so a
// service-side cap below our requested range cannot silently truncate a list.
export async function collectionPages<T>(
  read: (from: number, to: number, options: { count?: "exact" }) => PromiseLike<Page<T>>,
) {
  const rows: T[] = [];
  const size = 200;
  let total: number | null = null;
  do {
    const { data, error, count } = await read(rows.length, rows.length + size - 1, rows.length ? {} : { count: "exact" });
    if (error) throw error;
    if (!rows.length) total = count;
    if (!data?.length) {
      if (total != null && rows.length < total) throw new Error("Collection changed while loading. Please refresh.");
      break;
    }
    rows.push(...data);
    if (total == null && data.length < size) break;
  } while (total == null || rows.length < total);
  return rows;
}
