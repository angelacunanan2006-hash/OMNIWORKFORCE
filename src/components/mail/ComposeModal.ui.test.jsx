import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ComposeModal from "./ComposeModal";
import { ALL_ROLES, ROLES } from "../../constants/roles";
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

// The version of the window with the person choice and the AI helper switched on, the way the app wires it.
const PEOPLE = [
  { id: 7, email: "hr@omniworkforce.ph", role: ROLES.RECRUITERS_HR },
  { id: 8, email: "hr.second@omniworkforce.ph", role: ROLES.RECRUITERS_HR },
  { id: 9, email: "payroll@omniworkforce.ph", role: ROLES.PAYROLL },
];

function FullHarness({ onDraftWithAi, replyContext = null, startRole = "", startPerson = "", startPersonLabel = "", startSubject = "", startBody = "" }) {
  const [recipientRole, setRecipientRole] = useState(startRole);
  const [recipientUserId, setRecipientUserId] = useState(startPerson);
  const [subject, setSubject] = useState(startSubject);
  const [body, setBody] = useState(startBody);
  return (
    <ComposeModal
      open
      roles={ALL_ROLES}
      recipientRole={recipientRole}
      setRecipientRole={setRecipientRole}
      people={PEOPLE}
      recipientUserId={recipientUserId}
      recipientUserLabel={startPersonLabel}
      setRecipientUserId={setRecipientUserId}
      subject={subject}
      setSubject={setSubject}
      body={body}
      setBody={setBody}
      attachments={[]}
      setAttachments={() => {}}
      showToast={() => {}}
      onClose={() => {}}
      onSend={() => {}}
      onDraftWithAi={onDraftWithAi}
      replyContext={replyContext}
    />
  );
}

describe("Compose email: who will see it", () => {
  it("offers only the people of the chosen department, and says who will see the message", async () => {
    render(<FullHarness onDraftWithAi={vi.fn()} />);
    expect(screen.queryByLabelText("To person")).toBeNull();

    await userEvent.selectOptions(screen.getByLabelText("To Department"), ROLES.RECRUITERS_HR);
    const person = screen.getByLabelText("To person");
    const options = [...person.querySelectorAll("option")].map((o) => o.textContent);
    expect(options).toEqual([`Everyone in ${ROLES.RECRUITERS_HR}`, "hr@omniworkforce.ph", "hr.second@omniworkforce.ph"]);
    expect(screen.getByRole("note").textContent).toMatch(/Everyone in Recruiters & HR \(and Admin Office\) will see this/);

    await userEvent.selectOptions(person, "8");
    expect(screen.getByRole("note").textContent).toBe(
      "Private: only you and hr.second@omniworkforce.ph will see this message and get the notification."
    );
  });

  it("goes back to the whole department when the department changes", async () => {
    render(<FullHarness onDraftWithAi={vi.fn()} startRole={ROLES.RECRUITERS_HR} startPerson="7" />);
    expect(screen.getByLabelText("To person").value).toBe("7");
    await userEvent.selectOptions(screen.getByLabelText("To Department"), ROLES.PAYROLL);
    expect(screen.getByLabelText("To person").value).toBe("");
    expect(screen.getByRole("note").textContent).toMatch(/^Everyone in Payroll Officers/);
  });

  it("keeps the person of a reply even before the people list has them", () => {
    render(
      <FullHarness
        onDraftWithAi={vi.fn()}
        startRole={ROLES.EMPLOYEE}
        startPerson="42"
        startPersonLabel="agent.one@omniworkforce.ph"
      />
    );
    expect(screen.getByLabelText("To person").value).toBe("42");
    expect(screen.getByRole("note").textContent).toMatch(/only you and agent.one@omniworkforce.ph will see/);
  });
});

describe("Compose email: Draft with AI", () => {
  it("is closed until asked for, and cannot run with nothing to write about", async () => {
    render(<FullHarness onDraftWithAi={vi.fn()} />);
    expect(screen.queryByLabelText("What do you want to say?")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    expect(screen.getByRole("button", { name: "Write my email" }).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText("What do you want to say?"), "ask payroll about overtime");
    expect(screen.getByRole("button", { name: "Write my email" }).disabled).toBe(false);
  });

  it("sends the note, the department and the person, then fills in the subject and message", async () => {
    const onDraftWithAi = vi.fn(async () => ({ subject: "Overtime question", body: "Hi,\n\nPlease check my overtime.\n\nRegards," }));
    render(<FullHarness onDraftWithAi={onDraftWithAi} startRole={ROLES.RECRUITERS_HR} startPerson="7" />);
    await userEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    await userEvent.type(screen.getByLabelText("What do you want to say?"), "ask about overtime");
    await userEvent.click(screen.getByRole("button", { name: "Write my email" }));

    expect(onDraftWithAi).toHaveBeenCalledWith({
      instruction: "ask about overtime",
      subject: "",
      body: "",
      recipientRole: ROLES.RECRUITERS_HR,
      recipientEmail: "hr@omniworkforce.ph",
      replyTo: null,
    });
    expect(await screen.findByDisplayValue("Overtime question")).toBeTruthy();
    expect(screen.getByLabelText("Message").value).toBe("Hi,\n\nPlease check my overtime.\n\nRegards,");
  });

  it("lets the person undo the draft and get their own text back", async () => {
    const onDraftWithAi = vi.fn(async () => ({ subject: "AI subject", body: "AI body" }));
    render(<FullHarness onDraftWithAi={onDraftWithAi} startSubject="My subject" startBody="my rough words" />);
    await userEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    // With a rough draft and no note, the button offers to improve it.
    await userEvent.click(screen.getByRole("button", { name: "Improve my text" }));
    expect(await screen.findByDisplayValue("AI subject")).toBeTruthy();
    expect(screen.getByLabelText("Message").value).toBe("AI body");

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByLabelText("Subject").value).toBe("My subject");
    expect(screen.getByLabelText("Message").value).toBe("my rough words");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("passes the message being answered, and leaves the text alone when the AI fails", async () => {
    const reply = { from: "hr@omniworkforce.ph", subject: "Schedule", body: "Can you attend?" };
    const onDraftWithAi = vi.fn(async () => null);
    render(<FullHarness onDraftWithAi={onDraftWithAi} replyContext={reply} startRole={ROLES.RECRUITERS_HR} startBody="keep me" />);
    await userEvent.click(screen.getByRole("button", { name: "Draft with AI" }));
    await userEvent.type(screen.getByLabelText("What do you want to say?"), "say yes");
    await userEvent.click(screen.getByRole("button", { name: "Write my email" }));
    expect(onDraftWithAi.mock.calls[0][0].replyTo).toEqual(reply);
    expect(screen.getByLabelText("Message").value).toBe("keep me");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("is not shown at all when the app gives no AI helper", () => {
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Draft with AI" })).toBeNull();
  });
});

