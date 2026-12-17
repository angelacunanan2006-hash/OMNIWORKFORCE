import { useCallback, useEffect, useState } from "react";
import { friendlyMessage } from "../utils/loadFailure";

const API_BASE = "/api";

export async function adminApiRequest(path, authHeader, options = {}, onResponse) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...authHeader,
      ...options.headers,
    },
  });

  onResponse?.(response);
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const fallback =
      response.status === 403
        ? "You do not have permission to perform this action (403)."
        : response.status === 401
          ? "Your session expired. Please sign in again."
          : `Request failed (${response.status}).`;
    throw new Error(data?.error || data?.message || fallback);
  }
  return data;
}

export function useAdminRows(path, authHeader) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  // How many rows exist in total, when the server sent only the newest page of a long list.
  const [total, setTotal] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      let reportedTotal = null;
      const data = await adminApiRequest(path, authHeader, {}, (response) => {
        const header = Number(response.headers?.get?.("X-Total-Count"));
        reportedTotal = Number.isFinite(header) && header >= 0 ? header : null;
      });
      if (!Array.isArray(data)) throw new Error("The server returned an unexpected response.");
      setRows(data);
      setTotal(reportedTotal);
    } catch (requestError) {
      setError(friendlyMessage(requestError, "Could not load data."));
    } finally {
      setLoading(false);
    }
  }, [path, authHeader]);

  // "Show more": the next page of a long list, added under the rows already on screen.
  const loadMore = useCallback(async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      let reportedTotal = null;
      const next = `${path}${path.includes("?") ? "&" : "?"}offset=${rows.length}`;
      const data = await adminApiRequest(next, authHeader, {}, (response) => {
        const header = Number(response.headers?.get?.("X-Total-Count"));
        reportedTotal = Number.isFinite(header) && header >= 0 ? header : null;
      });
      if (!Array.isArray(data)) throw new Error("The server returned an unexpected response.");
      setRows((current) => {
        const seen = new Set(current.map((row) => String(row.id)));
        return [...current, ...data.filter((row) => !seen.has(String(row.id)))];
      });
      if (reportedTotal !== null) setTotal(reportedTotal);
    } catch (requestError) {
      setError(friendlyMessage(requestError, "Could not load more."));
    } finally {
      setLoadingMore(false);
    }
  }, [path, authHeader, rows.length, loadingMore]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { rows, setRows, loading, loadingMore, error, reload, loadMore, total };
}
