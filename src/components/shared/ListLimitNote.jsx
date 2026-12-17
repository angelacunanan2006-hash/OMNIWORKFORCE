/**
 * Shown when the server sent only the newest part of a long list, so nobody mistakes it for everything.
 * With `onLoadMore` it also offers "Show more", which adds the next page under the rows already shown.
 */
export default function ListLimitNote({ shown, total, noun = "records", onLoadMore, loading = false }) {
  if (!Number.isFinite(total) || !Number.isFinite(shown) || total <= shown) return null;
  return (
    <div className="admin-notice" role="note">
      Showing the newest {shown.toLocaleString()} of {total.toLocaleString()} {noun}.{" "}
      {onLoadMore ? "Totals on this screen cover only the rows shown." : "Older ones are not shown on this screen, so totals here cover only these."}
      {onLoadMore && (
        <>
          {" "}
          <button type="button" className="admin-secondary-btn" onClick={onLoadMore} disabled={loading}>
            {loading ? "Loading…" : "Show more"}
          </button>
        </>
      )}
    </div>
  );
}
