/** Shown when the server sent only the newest part of a long list, so nobody mistakes it for everything. */
export default function ListLimitNote({ shown, total, noun = "records" }) {
  if (!Number.isFinite(total) || !Number.isFinite(shown) || total <= shown) return null;
  return (
    <div className="admin-notice" role="note">
      Showing the newest {shown.toLocaleString()} of {total.toLocaleString()} {noun}. Older ones are not shown on this screen, so totals here cover only these.
    </div>
  );
}
