import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import GmailPanel from "./GmailPanel";
import { ROLES } from "../../constants/roles";
import { mapEmail } from "../../utils/mapEmail";

const NOW = new Date().toISOString();

function inboxMail(id, overrides = {}) {
  return {
    ...mapEmail(
      {
        id,
        sender_email: "hr@omniworkforce.ph",
        recipient_role: ROLES.PAYROLL,
        subject: `Subject ${id}`,
        body: `Body of message ${id}`,
        created_at: NOW,
        is_read: false,
        attachments: [],
        ...overrides.raw,
      },
      "inbox"
    ),
    starred: false,
    ...overrides.extra,
  };
}

function setup(emails, overrides = {}) {
  const props = {
    role: ROLES.PAYROLL,
    emailFolder: "inbox",
    setEmailFolder: vi.fn(),
    emails,
    inboxUnreadCount: emails.filter((e) => e.unread).length,
    starredCount: 0,
    emailHandleDisplay: "payroll@omniworkforce.ph",
    openEmail: vi.fn(),
    toggleStar: vi.fn(),
    downloadAttachment: vi.fn(),
    fetchAttachmentBlobUrl: vi.fn(async () => "blob:preview-1"),
    openComposeModal: vi.fn(),
    onReplyEmail: vi.fn(),
    ...overrides,
  };
  render(<GmailPanel {...props} />);
  return props;
}

describe("Department Email screen", () => {
  it("lists messages, marks unread ones, and shows the unread count", () => {
    setup([inboxMail("1"), inboxMail("2", { raw: { is_read: true } })]);
    expect(screen.getByRole("heading", { name: "Department Email" })).toBeTruthy();
    expect(screen.getByText("Subject 1")).toBeTruthy();
    expect(screen.getByText("Subject 2")).toBeTruthy();
    expect(screen.getAllByLabelText("Unread").length).toBe(1);
    expect(within(screen.getByRole("navigation", { name: "Mailbox folders" })).getByText("1")).toBeTruthy();
  });

  it("opens a message from the keyboard-reachable row button", async () => {
    const props = setup([inboxMail("1")]);
    // The row's open control is a real button, so Tab + Enter works without a mouse.
    const open = screen.getByRole("button", { name: /Subject 1/ });
    open.focus();
    await userEvent.keyboard("{Enter}");
    expect(props.openEmail).toHaveBeenCalledTimes(1);
    expect(props.openEmail.mock.calls[0][0].id).toBe("1");
    expect(await screen.findByRole("article")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
  });

  it("starring a message does not open it", async () => {
    const props = setup([inboxMail("1")]);
    await userEvent.click(screen.getByRole("button", { name: "Star email" }));
    expect(props.toggleStar).toHaveBeenCalledWith("1");
    expect(props.openEmail).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("shows a starred message with the remove-star label", () => {
    setup([inboxMail("1", { extra: { starred: true } })]);
    expect(screen.getByRole("button", { name: "Remove star" })).toBeTruthy();
  });

  it("goes back from the reader to the list", async () => {
    setup([inboxMail("1"), inboxMail("2")]);
    await userEvent.click(screen.getByRole("button", { name: /Subject 2/ }));
    expect(await screen.findByRole("article")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Subject 1")).toBeTruthy();
  });

  it("replies to the sender's department", async () => {
    const props = setup([inboxMail("1")]);
    await userEvent.click(screen.getByRole("button", { name: /Subject 1/ }));
    await userEvent.click(await screen.findByRole("button", { name: `Reply to ${ROLES.RECRUITERS_HR}` }));
    expect(props.onReplyEmail).toHaveBeenCalledTimes(1);
    expect(props.onReplyEmail.mock.calls[0][0].id).toBe("1");
  });

  it("replies privately to the person who wrote the message, so only the two of them see it", async () => {
    const props = setup([inboxMail("1", { raw: { sender_id: 7, sender_role: ROLES.RECRUITERS_HR } })]);
    await userEvent.click(screen.getByRole("button", { name: /Subject 1/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Reply privately to hr@omniworkforce.ph" }));
    const email = props.onReplyEmail.mock.calls[0][0];
    expect(email.replyUserId).toBe("7");
    expect(email.replyRole).toBe(ROLES.RECRUITERS_HR);
  });

  it("knows the sender's department from the server, not from the look of the address", () => {
    const mail = mapEmail(
      { id: 5, sender_id: 12, sender_email: "maria.cruz@bpo.example", sender_role: ROLES.EMPLOYEE, recipient_role: ROLES.PAYROLL, subject: "S", body: "B", created_at: NOW },
      "inbox"
    );
    expect(mail.replyRole).toBe(ROLES.EMPLOYEE);
    expect(mail.replyUserId).toBe("12");
  });

  it("a message you sent to one person is shown as sent to them, and a reply from there goes to them again", () => {
    const direct = mapEmail(
      { id: 6, sender_id: 1, recipient: "hr@omniworkforce.ph", recipient_id: 7, recipient_role: ROLES.RECRUITERS_HR, subject: "S", body: "B", created_at: NOW },
      "sent"
    );
    expect(direct.sender).toBe("To: hr@omniworkforce.ph");
    expect(direct.direct).toBe(true);
    expect(direct.replyUserId).toBe("7");
    const department = mapEmail(
      { id: 7, sender_id: 1, recipient: "hr@omniworkforce.ph", recipient_id: null, recipient_role: ROLES.RECRUITERS_HR, subject: "S", body: "B", created_at: NOW },
      "sent"
    );
    expect(department.sender).toBe(`To: ${ROLES.RECRUITERS_HR}`);
    expect(department.direct).toBe(false);
    expect(department.replyUserId).toBe("");
  });

  it("shows attachments with size and a Download button", async () => {
    const props = setup([
      inboxMail("1", {
        raw: {
          attachments: [
            { id: 11, name: "payslips.zip", mime_type: "application/zip", size: 2048 },
            { id: 12, name: "photo.png", mime_type: "image/png", size: 4096 },
          ],
        },
      }),
    ]);
    // The list row shows how many files are attached.
    expect(screen.getByTitle("2 files attached")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /Subject 1/ }));
    expect(await screen.findByText("2 Attachments")).toBeTruthy();
    expect(screen.getByText("payslips.zip")).toBeTruthy();
    expect(screen.getByText("2.0 KB")).toBeTruthy();

    const downloads = screen.getAllByRole("button", { name: /Download/ });
    expect(downloads.length).toBe(2);
    await userEvent.click(downloads[0]);
    expect(props.downloadAttachment).toHaveBeenCalledWith("1", expect.objectContaining({ id: "11", name: "payslips.zip" }));
  });

  it("previews picture attachments only, and can hide the preview again", async () => {
    const props = setup([
      inboxMail("1", {
        raw: {
          attachments: [
            { id: 11, name: "payslips.zip", mime_type: "application/zip", size: 2048 },
            { id: 12, name: "photo.png", mime_type: "image/png", size: 4096 },
          ],
        },
      }),
    ]);
    await userEvent.click(screen.getByRole("button", { name: /Subject 1/ }));
    expect((await screen.findAllByRole("button", { name: "Preview" })).length).toBe(1);

    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(props.fetchAttachmentBlobUrl).toHaveBeenCalledWith("1", expect.objectContaining({ id: "12" }));
    const image = await screen.findByRole("img", { name: "photo.png" });
    expect(image.getAttribute("src")).toBe("blob:preview-1");

    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("img", { name: "photo.png" })).toBeNull();
  });

  it("searches by sender, subject, text and attachment name", async () => {
    setup([
      inboxMail("1", { raw: { subject: "March payroll", body: "Please review" } }),
      inboxMail("2", {
        raw: {
          subject: "Hiring update",
          attachments: [{ id: 21, name: "shortlist.pdf", mime_type: "application/pdf", size: 900 }],
        },
      }),
    ]);
    const search = screen.getByLabelText("Search department mail");

    await userEvent.type(search, "shortlist");
    expect(screen.getByText("Hiring update")).toBeTruthy();
    expect(screen.queryByText("March payroll")).toBeNull();

    await userEvent.clear(search);
    await userEvent.type(search, "nothing like this");
    expect(screen.getByText("No matching messages")).toBeTruthy();
  });

  it("shows a helpful empty state for each folder", () => {
    setup([], { emailFolder: "starred" });
    expect(screen.getByText("No messages in this folder")).toBeTruthy();
    expect(screen.getByText(/Star important emails/)).toBeTruthy();
  });

  it("switches folders and opens the compose window", async () => {
    const props = setup([inboxMail("1")]);
    await userEvent.click(screen.getByRole("button", { name: "Sent" }));
    expect(props.setEmailFolder).toHaveBeenCalledWith("sent");
    await userEvent.click(screen.getByRole("button", { name: "Compose Mail" }));
    expect(props.openComposeModal).toHaveBeenCalledTimes(1);
  });
});
