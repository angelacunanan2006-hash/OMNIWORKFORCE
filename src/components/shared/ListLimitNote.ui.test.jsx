import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ListLimitNote from "./ListLimitNote";
import { useAdminRows } from "../../hooks/useAdminRows";

afterEach(() => vi.unstubAllGlobals());

// One stable object, as the real app passes (a new object on every render would reload the list every render).
const AUTH = {};

function Probe({ path }) {
  const { rows, loading, total } = useAdminRows(path, {});
  if (loading) return <p>loading</p>;
  return <ListLimitNote shown={rows.length} total={total} noun="applicants" />;
}

function stubList(rows, headers = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: (name) => headers[name] ?? null },
      json: async () => rows,
    }))
  );
}

describe("long-list note", () => {
  it("says how much is shown when the server sent only the newest page", async () => {
    stubList([{ id: 1 }, { id: 2 }], { "X-Total-Count": "1350" });
    render(<Probe path="/applicants" />);
    const note = await screen.findByRole("note");
    expect(note.textContent).toContain("Showing the newest 2 of 1,350 applicants");
  });

  it("stays silent when everything was sent, or when the server gave no total", async () => {
    stubList([{ id: 1 }, { id: 2 }], { "X-Total-Count": "2" });
    const { unmount } = render(<Probe path="/applicants" />);
    await screen.findByText(/^$/, {}, { timeout: 50 }).catch(() => {});
    expect(screen.queryByRole("note")).toBeNull();
    unmount();
    stubList([{ id: 1 }]);
    render(<Probe path="/applicants" />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("note")).toBeNull();
  });
});

function Pager({ path }) {
  const { rows, loading, loadingMore, total, loadMore } = useAdminRows(path, AUTH);
  if (loading) return <p>loading</p>;
  return (
    <>
      <ul>{rows.map((row) => <li key={row.id}>row {row.id}</li>)}</ul>
      <ListLimitNote shown={rows.length} total={total} noun="applicants" onLoadMore={loadMore} loading={loadingMore} />
    </>
  );
}

describe("Show more", () => {
  it("adds the next page under the rows on screen, until everything is shown", async () => {
    const all = [1, 2, 3, 4, 5].map((id) => ({ id }));
    const urls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => {
        urls.push(String(url));
        const offset = Number(new URL(String(url), "http://x").searchParams.get("offset") || 0);
        return { ok: true, status: 200, headers: { get: (name) => (name === "X-Total-Count" ? "5" : null) }, json: async () => all.slice(offset, offset + 2) };
      })
    );
    render(<Pager path="/applicants" />);
    expect((await screen.findByRole("note")).textContent).toContain("Showing the newest 2 of 5 applicants");

    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getByText("row 4")).toBeTruthy());
    expect(urls.at(-1)).toBe("/api/applicants?offset=2");
    expect(screen.getByRole("note").textContent).toContain("Showing the newest 4 of 5");

    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getByText("row 5")).toBeTruthy());
    expect(urls.at(-1)).toBe("/api/applicants?offset=4");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("keeps the rows and shows a plain message when more cannot be loaded", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls > 1) throw new TypeError("Failed to fetch");
        return { ok: true, status: 200, headers: { get: (name) => (name === "X-Total-Count" ? "5" : null) }, json: async () => [{ id: 1 }, { id: 2 }] };
      })
    );
    function Probe() {
      const { rows, loading, error, total, loadMore } = useAdminRows("/applicants", AUTH);
      if (loading) return <p>loading</p>;
      return (
        <>
          <p>{rows.length} rows</p>
          {error && <div role="alert">{error}</div>}
          <ListLimitNote shown={rows.length} total={total} noun="applicants" onLoadMore={loadMore} />
        </>
      );
    }
    render(<Probe />);
    await userEvent.click(await screen.findByRole("button", { name: "Show more" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(/Failed to fetch|TypeError/);
    expect(screen.getByText("2 rows")).toBeTruthy();
  });
});
