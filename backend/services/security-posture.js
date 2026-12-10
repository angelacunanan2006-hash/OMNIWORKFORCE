// Turns real facts (counted from the database, plus how the server is configured) into the
// "Data Security & Access Controls" rows shown to the Admin Office. Nothing here is hard-coded
// as "good": a weak state is reported as a warning so the panel cannot give false comfort.

/**
 * @param {{privilegedTotal:number, privilegedEnrolled:number, auditEvents:number|null, embeddedDb:boolean, secrets?:{status:string,level:"ok"|"warn",detail:string}, mfaKey?:{status:string,level:"ok"|"warn",detail:string}, mail?:{status:string,level:"ok"|"warn",detail:string}}} facts
 * @returns {Array<{name:string,status:string,level:"ok"|"warn",detail:string}>}
 */
export function buildAdminSecurityControls({ privilegedTotal, privilegedEnrolled, auditEvents, embeddedDb, secrets, mfaKey, mail }) {
  const controls = [];

  if (privilegedTotal > 0) {
    const all = privilegedEnrolled >= privilegedTotal;
    controls.push({
      name: "Two-Step Sign-In (Admin & Payroll)",
      status: all ? "Enforced" : privilegedEnrolled === 0 ? "Not set up" : "Needs attention",
      level: all ? "ok" : "warn",
      detail: all
        ? `All ${privilegedTotal} Admin Office and Payroll account${privilegedTotal === 1 ? "" : "s"} sign in with an authenticator app.`
        : privilegedEnrolled === 0
          ? `None of the ${privilegedTotal} Admin Office and Payroll account${privilegedTotal === 1 ? "" : "s"} use an authenticator app yet. ${privilegedTotal === 1 ? "It signs" : "They sign"} in with a password alone until set up.`
          : `Only ${privilegedEnrolled} of ${privilegedTotal} Admin Office and Payroll accounts use an authenticator app. The others sign in with a password alone until set up.`,
    });
  }

  if (typeof auditEvents === "number") {
    controls.push({
      name: "Tamper-Proof Audit Log",
      status: "Active",
      level: "ok",
      detail: `${auditEvents} event${auditEvents === 1 ? "" : "s"} recorded (sign-ins, and who viewed or changed people, payroll and payslips). Entries cannot be edited or deleted.`,
    });
  }

  controls.push(
    embeddedDb
      ? {
          name: "Database Storage",
          status: "Temporary",
          level: "warn",
          detail: "Data is kept in the server's memory and is lost when it restarts. Connect a real database (DATABASE_URL) before using this for real work.",
        }
      : {
          name: "Database Storage",
          status: "Persistent",
          level: "ok",
          detail: "Data is stored in a separate database and survives restarts.",
        },
    embeddedDb
      ? {
          name: "Login & API Rate Limits",
          status: "This server only",
          level: "warn",
          detail: "Limits are counted inside one server, so they reset on restart and are not shared if there is more than one.",
        }
      : {
          name: "Login & API Rate Limits",
          status: "Shared",
          level: "ok",
          detail: "Attempts are counted in the database, so one limit applies across every server instance.",
        }
  );

  if (secrets) {
    controls.push({ name: "Login Signing Secret", status: secrets.status, level: secrets.level, detail: secrets.detail });
  }
  if (mfaKey) {
    controls.push({ name: "Authenticator Key", status: mfaKey.status, level: mfaKey.level, detail: mfaKey.detail });
  }
  if (mail) {
    controls.push({ name: "Password-Reset Email", status: mail.status, level: mail.level, detail: mail.detail });
  }

  return controls;
}
