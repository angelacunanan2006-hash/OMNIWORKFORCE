import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ListLimitNote from "./ListLimitNote";
import { useAdminRows } from "../../hooks/useAdminRows";

afterEach(() => vi.unstubAllGlobals());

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
