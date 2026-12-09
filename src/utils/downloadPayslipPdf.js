import { jsPDF } from "jspdf";

const BRAND_LOGO_URL = "/assets/aistudio/Omni_Workforce_System_Presentation_Template.pptx_b57a1fb6.jpg";
let cachedLogoPngPromise = null;

function loadBrandLogoPng() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (cachedLogoPngPromise) return cachedLogoPngPromise;
  cachedLogoPngPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 256;
        const radius = 44;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.beginPath();
        ctx.moveTo(radius, 0);
        ctx.lineTo(size - radius, 0);
        ctx.quadraticCurveTo(size, 0, size, radius);
        ctx.lineTo(size, size - radius);
        ctx.quadraticCurveTo(size, size, size - radius, size);
        ctx.lineTo(radius, size);
        ctx.quadraticCurveTo(0, size, 0, size - radius);
        ctx.lineTo(0, radius);
        ctx.quadraticCurveTo(0, 0, radius, 0);
        ctx.closePath();
        ctx.clip();

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size, size);

        const pad = 12;
        ctx.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
        resolve(canvas.toDataURL("image/png"));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = BRAND_LOGO_URL;
  });
  return cachedLogoPngPromise;
}

function pdfCurrency(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "PHP 0.00";
  return `PHP ${amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pdfDate(value) {
  if (!value) return "—";
  const parsed = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

function safeFilenamePart(value = "") {
  return String(value)
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export async function downloadPayslipPdf(slip, runMeta = {}) {
  const logoPng = await loadBrandLogoPng();

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 18;
  const contentWidth = pageWidth - marginX * 2;

  const periodStart = runMeta.period_start ?? slip.period_start;
  const periodEnd = runMeta.period_end ?? slip.period_end;
  const payoutDate = runMeta.payout_date ?? slip.payout_date;
  const status = String(runMeta.status ?? slip.status ?? "Paid").toUpperCase();

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 34, "F");
  doc.setFillColor(37, 99, 235);
  doc.rect(0, 34, pageWidth, 2.2, "F");

  // Official OmniWorkforce Brand Logo
  if (logoPng) {
    doc.addImage(logoPng, "PNG", marginX, 9, 14, 14);
  } else {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(marginX, 9, 14, 14, 3, 3, "F");
    doc.setTextColor(37, 99, 235);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text("OW", marginX + 7, 17.5, { align: "center" });
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text("OmniWorkforce", marginX + 18, 15.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text("Official Employee Payroll Statement", marginX + 18, 21.5);

  // Status Pill on Header Right
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(pageWidth - marginX - 28, 11, 28, 9, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(status, pageWidth - marginX - 14, 16.8, { align: "center" });

  // Employee & Pay Period Metadata Card
  let y = 44;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, y, contentWidth, 36, 3, 3, "FD");

  const col1X = marginX + 6;
  const col2X = marginX + contentWidth / 2 + 4;

  const drawField = (x, topY, label, value) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(label.toUpperCase(), x, topY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(String(value || "—"), x, topY + 5);
  };

  drawField(col1X, y + 7, "Employee Name", slip.employee_name);
  drawField(col2X, y + 7, "Employee Code", slip.employee_code);
  drawField(col1X, y + 18.5, "Position / Account", slip.position || "Staff Member");
  drawField(col2X, y + 18.5, "Pay Period", `${pdfDate(periodStart)} - ${pdfDate(periodEnd)}`);
  drawField(col1X, y + 30, "Monthly Base Salary", pdfCurrency(slip.monthly_base_salary));
  drawField(col2X, y + 30, "Payout Date", pdfDate(payoutDate));

  y += 45;

  // Section Helper
  const drawTableSection = (title, rows, totalLabel, totalAmount, accentRgb) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX, y);
    y += 4;

    // Table header bar
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, y, contentWidth, 7.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text("DESCRIPTION", marginX + 4, y + 5);
    doc.text("AMOUNT (PHP)", pageWidth - marginX - 4, y + 5, { align: "right" });
    y += 7.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.2);
    const items = rows.length ? rows : [{ label: `No ${title.toLowerCase()} recorded`, amount: 0 }];
    items.forEach((item) => {
      doc.setTextColor(30, 41, 59);
      doc.text(String(item.label || "Item"), marginX + 4, y + 5.5);
      doc.setFont("helvetica", "bold");
      doc.text(pdfCurrency(item.amount), pageWidth - marginX - 4, y + 5.5, { align: "right" });
      doc.setFont("helvetica", "normal");
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + 8, pageWidth - marginX, y + 8);
      y += 8;
    });

    // Total row
    doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    doc.rect(marginX, y, contentWidth, 8.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(totalLabel, marginX + 4, y + 5.8);
    doc.text(pdfCurrency(totalAmount), pageWidth - marginX - 4, y + 5.8, { align: "right" });
    y += 15;
  };

  const earningsRows = [
    { label: "Basic Pay (Semi-Monthly)", amount: slip.basic_pay },
    ...(Array.isArray(slip.earnings) ? slip.earnings : []),
  ];

  drawTableSection("Earnings", earningsRows, "Gross Pay", slip.gross_pay, [239, 246, 255]);
  drawTableSection(
    "Deductions",
    Array.isArray(slip.deductions) ? slip.deductions : [],
    "Total Deductions",
    slip.total_deductions,
    [254, 242, 242]
  );

  // Net Take-Home Pay Box
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.5);
  doc.roundedRect(marginX, y, contentWidth, 18, 3, 3, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(30, 64, 175);
  doc.text("NET TAKE-HOME PAY", marginX + 6, y + 7.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text("Final verified disbursement amount", marginX + 6, y + 13);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(pdfCurrency(slip.net_pay), pageWidth - marginX - 6, y + 11.8, { align: "right" });

  // Footer
  const footerY = doc.internal.pageSize.getHeight() - 18;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.line(marginX, footerY - 5, pageWidth - marginX, footerY - 5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    "This is a system-generated payroll statement from OmniWorkforce. Variable earnings and deductions reflect payroll-approved records.",
    marginX,
    footerY
  );
  doc.text(
    `Ref #SLIP-${slip.id || "000"}  |  Generated ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit" })}`,
    marginX,
    footerY + 4.5
  );

  const code = safeFilenamePart(slip.employee_code || slip.employee_name || "Employee");
  const periodTag = safeFilenamePart(String(periodEnd || payoutDate || "statement").slice(0, 10));
  doc.save(`OmniWorkforce_Payslip_${code}_${periodTag}.pdf`);
}
