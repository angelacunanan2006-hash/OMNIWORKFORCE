import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MainBoard from "./MainBoard";
import { ROLES } from "../../constants/roles";
import { makeFile, mockFetch } from "../../test/helpers";

const REACTION_KEYS = ["like", "love", "celebrate", "insightful", "support", "fire"];

function makePost(overrides = {}) {
  return {
    id: "7",
    initials: "HR",
    author: "HR Specialist (hr@omniworkforce.ph)",
    roleTag: ROLES.RECRUITERS_HR,
    time: "Just now",
    createdAt: new Date().toISOString(),
    body: "Quarterly town hall moved to Friday",
    image: "",
    attachments: [],
    reactions: Object.fromEntries(REACTION_KEYS.map((key) => [key, { emoji: "*", label: key, count: 0, reacted: false }])),
    ...overrides,
  };
}

const AUTH = { Authorization: "Bearer test-token" };

function Harness({ role, posts = [], postsTotal = null, loadOlderPosts = () => {}, showToast = () => {}, handleMainBoardPost = () => {} }) {
  const [postContent, setPostContent] = useState("");
  const [postImageName, setPostImageName] = useState("");
  const [postFiles, setPostFiles] = useState([]);
  const fileInputRef = useRef(null);
  return (
    <MainBoard
      posts={posts}
      postsTotal={postsTotal}
      loadOlderPosts={loadOlderPosts}
      postContent={postContent}
      setPostContent={setPostContent}
      fileInputRef={fileInputRef}
      postImageName={postImageName}
      setPostImageName={setPostImageName}
      postFiles={postFiles}
      setPostFiles={setPostFiles}
      handleMainBoardPost={handleMainBoardPost}
      toggleReaction={() => {}}
      deletePost={() => {}}
      role={role}
      authHeader={AUTH}
      showToast={showToast}
      onOpenAnalytics={() => {}}
    />
  );
}

const filesInput = () => screen.getByLabelText("Attach files to this announcement");

describe("Main Board: who can post", () => {
  for (const role of [ROLES.ADMIN, ROLES.RECRUITERS_HR, ROLES.PAYROLL]) {
    it(`${role} sees the announcement composer`, () => {
      render(<Harness role={role} />);
      expect(screen.getByRole("heading", { name: "Post an Announcement" })).toBeTruthy();
      expect(screen.getByRole("button", { name: /publish announcement/i })).toBeTruthy();
    });
  }

  for (const role of [ROLES.RECRUITMENT, ROLES.EMPLOYEE]) {
    it(`${role} can read the feed but not post`, () => {
      render(<Harness role={role} />);
      expect(screen.queryByRole("heading", { name: "Post an Announcement" })).toBeNull();
      expect(screen.queryByRole("button", { name: /publish announcement/i })).toBeNull();
      expect(screen.getByText(/You are viewing the live company feed/i)).toBeTruthy();
    });
  }
});

describe("Main Board: writing an announcement", () => {
  it("keeps Publish switched off until there is text, then publishes", async () => {
    const handleMainBoardPost = vi.fn();
    render(<Harness role={ROLES.ADMIN} handleMainBoardPost={handleMainBoardPost} />);
    const publish = screen.getByRole("button", { name: /publish announcement/i });
    expect(publish.disabled).toBe(true);

    await userEvent.type(screen.getByPlaceholderText(/Share a company-wide update/i), "Holiday schedule is out");
    expect(publish.disabled).toBe(false);
    await userEvent.click(publish);
    expect(handleMainBoardPost).toHaveBeenCalledTimes(1);
  });

  it("shows attached files as chips and lets the author remove one", async () => {
    render(<Harness role={ROLES.ADMIN} />);
    fireEvent.change(filesInput(), {
      target: { files: [makeFile("agenda.pdf", "%PDF-1.4", "application/pdf"), makeFile("budget.xlsx", "PK")] },
    });

    const chips = await screen.findByRole("list", { name: "Attached files" });
    expect(within(chips).getByText("agenda.pdf")).toBeTruthy();
    expect(within(chips).getByText("budget.xlsx")).toBeTruthy();
    expect(screen.getByRole("button", { name: /files \(2\/3\)/i })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Remove agenda.pdf" }));
    expect(screen.queryByText("agenda.pdf")).toBeNull();
    expect(screen.getByText("budget.xlsx")).toBeTruthy();
  });

  it("refuses programs and scripts and keeps the files that are fine", async () => {
    const showToast = vi.fn();
    render(<Harness role={ROLES.ADMIN} showToast={showToast} />);
    fireEvent.change(filesInput(), {
      target: { files: [makeFile("run.exe", "MZ"), makeFile("notes.pdf", "%PDF-1.4", "application/pdf"), makeFile("a.pdf.bat", "x")] },
    });

    await screen.findByText("notes.pdf");
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(showToast.mock.calls[0][0]).toMatch(/cannot be attached/i);
    expect(screen.queryByText("run.exe")).toBeNull();
    expect(screen.queryByText("a.pdf.bat")).toBeNull();
  });

  it("allows at most 3 files per announcement", async () => {
    const showToast = vi.fn();
    render(<Harness role={ROLES.ADMIN} showToast={showToast} />);
    fireEvent.change(filesInput(), {
      target: { files: ["a", "b", "c", "d"].map((n) => makeFile(`${n}.txt`, "hello")) },
    });

    await screen.findByText("c.txt");
    expect(screen.queryByText("d.txt")).toBeNull();
    expect(showToast.mock.calls.at(-1)[0]).toMatch(/up to 3 files/i);
    expect(screen.getByRole("button", { name: /files \(3\/3\)/i }).disabled).toBe(true);
  });
});

describe("Main Board: reading announcements", () => {
  it("downloads an attached file with the signed-in header", async () => {
    const clicks = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const fetchMock = mockFetch(() => ({}));
    const post = makePost({
      attachments: [{ id: 3, name: "agenda.pdf", mime_type: "application/pdf", size: 2048, url: "/api/posts/7/attachments/3" }],
    });
    render(<Harness role={ROLES.EMPLOYEE} posts={[post]} />);

    expect(screen.getByText("Quarterly town hall moved to Friday")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /agenda\.pdf/i }));

    await waitFor(() => expect(clicks).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/api/posts/7/attachments/3", { headers: AUTH });
  });

  it("tells the reader when a download fails", async () => {
    const showToast = vi.fn();
    mockFetch(() => ({ status: 404, body: { error: "That file is no longer available." } }));
    const post = makePost({
      attachments: [{ id: 9, name: "old.pdf", mime_type: "application/pdf", size: 10, url: "/api/posts/7/attachments/9" }],
    });
    render(<Harness role={ROLES.EMPLOYEE} posts={[post]} showToast={showToast} />);

    await userEvent.click(screen.getByRole("button", { name: /old\.pdf/i }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("That file is no longer available."));
  });

  it("loads a protected picture with the sign-in header and then shows it", async () => {
    const fetchMock = mockFetch(() => ({}));
    render(<Harness role={ROLES.EMPLOYEE} posts={[makePost({ image: "/api/posts/7/image" })]} />);

    const picture = await screen.findByAltText("Announcement attachment");
    expect(picture.getAttribute("src")).toMatch(/^blob:/);
    expect(fetchMock).toHaveBeenCalledWith("/api/posts/7/image", { headers: AUTH });
  });

  it("shows a calm message when a picture cannot be loaded", async () => {
    mockFetch(() => ({ status: 404, body: {} }));
    render(<Harness role={ROLES.EMPLOYEE} posts={[makePost({ image: "/api/posts/7/image" })]} />);
    expect(await screen.findByText("Attachment image unavailable")).toBeTruthy();
  });
});

describe("Main Board: older posts", () => {
  it("says how many posts are shown and loads older ones on request", async () => {
    const loadOlderPosts = vi.fn();
    render(<Harness role={ROLES.EMPLOYEE} posts={[makePost({ id: "7" }), makePost({ id: "6", body: "Another post" })]} postsTotal={230} loadOlderPosts={loadOlderPosts} />);
    expect(screen.getByRole("note").textContent).toContain("Showing the newest 2 of 230 posts.");
    await userEvent.click(screen.getByRole("button", { name: "Show older posts" }));
    expect(loadOlderPosts).toHaveBeenCalledTimes(1);
  });

  it("shows nothing extra when every post is already on screen", () => {
    render(<Harness role={ROLES.EMPLOYEE} posts={[makePost()]} postsTotal={1} />);
    expect(screen.queryByRole("button", { name: "Show older posts" })).toBeNull();
  });
});
