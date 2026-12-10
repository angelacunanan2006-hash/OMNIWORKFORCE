import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import AuthImage from "./AuthImage";
import { mockFetch } from "../../test/helpers";

describe("AuthImage", () => {
  it("uses ordinary picture addresses as they are, without calling the server", () => {
    const fetchMock = mockFetch(() => ({}));
    render(<AuthImage src="/assets/team_milestone_celebration.jpg" authHeader={{ Authorization: "Bearer t" }} alt="Team" />);
    expect(screen.getByAltText("Team").getAttribute("src")).toBe("/assets/team_milestone_celebration.jpg");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the sign-in header for pictures behind sign-in", async () => {
    const fetchMock = mockFetch(() => ({}));
    render(<AuthImage src="/api/posts/5/image" authHeader={{ Authorization: "Bearer abc" }} alt="Private" />);
    expect(screen.getByLabelText("Loading picture")).toBeTruthy();
    expect((await screen.findByAltText("Private")).getAttribute("src")).toMatch(/^blob:/);
    expect(fetchMock).toHaveBeenCalledWith("/api/posts/5/image", { headers: { Authorization: "Bearer abc" } });
  });

  it("reports a failure instead of showing a broken picture", async () => {
    mockFetch(() => ({ status: 401, body: {} }));
    let failed = 0;
    render(<AuthImage src="/api/posts/5/image" authHeader={{ Authorization: "Bearer bad" }} alt="Private" onFailed={() => { failed += 1; }} />);
    await waitFor(() => expect(failed).toBe(1));
    expect(screen.queryByAltText("Private")).toBeNull();
  });
});
