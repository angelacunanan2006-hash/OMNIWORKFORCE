import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ComposeModal from "./ComposeModal";
import { ALL_ROLES } from "../../constants/roles";
import { makeFile, makeFileOfSize } from "../../test/helpers";

function Harness({ showToast = () => {}, onSend = () => {} }) {
  const [recipientRole, setRecipientRole] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [attachments, setAttachments] = useState([]);
  return (
    <ComposeModal
      open
      roles={ALL_ROLES}
      recipientRole={recipientRole}
      setRecipientRole={setRecipientRole}
      subject={subject}
      setSubject={setSubject}
      body={body}
      setBody={setBody}
      attachments={attachments}
      setAttachments={setAttachments}
      showToast={showToast}
      onClose={() => {}}
      onSend={onSend}
    />
  );
}

const fileInput = () => document.querySelector('input[type="file"]');
const pick = (...files) => fireEvent.change(fileInput(), { target: { files } });

describe("Compose email screen", () => {
  it("only lets you send once a department, subject and message are filled in", async () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    const send = screen.getByRole("button", { name: /send message/i });
    expect(send.disabled).toBe(true);

    await userEvent.selectOptions(screen.getByLabelText("To Department"), "Recruitment");
    await userEvent.type(screen.getByLabelText("Subject"), "Payslip question");
    expect(send.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("Message"), "Hello team");
    expect(send.disabled).toBe(false);

    await userEvent.click(send);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("shows the files it accepts as chips and lets you remove one", async () => {
    render(<Harness />);
    pick(makeFile("agenda.pdf", "%PDF-1.4", "application/pdf"), makeFile("photos.zip", "PK", "application/zip"));

    expect(await screen.findByText("agenda.pdf")).toBeTruthy();
    expect(screen.getByText("photos.zip")).toBeTruthy();
    expect(screen.getByText("PDF")).toBeTruthy();
    expect(screen.getByText("ZIP")).toBeTruthy();
    expect(screen.getByRole("button", { name: /attach \(2\/5\)/i })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Remove agenda.pdf" }));
    expect(screen.queryByText("agenda.pdf")).toBeNull();
    expect(screen.getByText("photos.zip")).toBeTruthy();
  });

  it("refuses programs and scripts, including a disguised double extension", async () => {
    const showToast = vi.fn();
    render(<Harness showToast={showToast} />);
    pick(makeFile("setup.exe", "MZ"), makeFile("invoice.pdf.exe", "MZ"), makeFile("page.html", "<html>"));

    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(3));
    for (const call of showToast.mock.calls) expect(call[0]).toMatch(/cannot be attached/i);
    expect(screen.queryByText("setup.exe")).toBeNull();
    expect(screen.queryByText("invoice.pdf.exe")).toBeNull();
    expect(document.querySelector(".compose-attachment-chip")).toBeNull();
  });

  it("refuses an empty file and a file over 3 MB", async () => {
    const showToast = vi.fn();
    render(<Harness showToast={showToast} />);
    pick(makeFile("empty.txt", ""), makeFileOfSize("huge.pdf", 3 * 1024 * 1024 + 1, "application/pdf"));

    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(2));
    expect(showToast.mock.calls[0][0]).toMatch(/empty/i);
    expect(showToast.mock.calls[1][0]).toMatch(/over 3 MB/i);
    expect(document.querySelector(".compose-attachment-chip")).toBeNull();
  });

  it("stops at 5 attachments", async () => {
    const showToast = vi.fn();
    render(<Harness showToast={showToast} />);
    pick(...[1, 2, 3, 4, 5].map((n) => makeFile(`file${n}.txt`, "hello")));
    await waitFor(() => expect(document.querySelectorAll(".compose-attachment-chip").length).toBe(5));

    pick(makeFile("sixth.txt", "hello"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast.mock.calls.at(-1)[0]).toMatch(/up to 5 files/i);
    expect(screen.queryByText("sixth.txt")).toBeNull();
    expect(screen.getByRole("button", { name: /attach \(5\/5\)/i }).disabled).toBe(true);
  });

  it("refuses files once the 3 MB total is used up", async () => {
    const showToast = vi.fn();
    render(<Harness showToast={showToast} />);
    pick(makeFileOfSize("first.pdf", 2 * 1024 * 1024, "application/pdf"));
    expect(await screen.findByText("first.pdf")).toBeTruthy();

    pick(makeFileOfSize("second.pdf", 2 * 1024 * 1024, "application/pdf"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast.mock.calls.at(-1)[0]).toMatch(/3 MB per message/i);
    expect(screen.queryByText("second.pdf")).toBeNull();
  });
});
