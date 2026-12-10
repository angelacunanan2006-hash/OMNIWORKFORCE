import db from "../config/db.js";

const PayrollRecord = {
  async getAll({ limit = null, offset = 0 } = {}) {
    const { rows } = await db.query(
      `SELECT payroll_records.*,
         applicants.name AS applicant_name,
         applicants.email AS applicant_email,
         applicants.phone AS applicant_phone,
         applicants.location AS applicant_location,
         applicants.bpo_status AS recruitment_stage,
         applicants.job_offer AS applicant_job_offer
       FROM payroll_records
       LEFT JOIN applicants ON applicants.id = payroll_records.applicant_id
       ORDER BY payroll_records.id ASC
       LIMIT $1::bigint OFFSET $2::bigint`,
      [limit, offset]
    );
    return rows;
  },

  async count() {
    const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM payroll_records");
    return rows[0].n;
  },

  async getById(id) {
    const { rows } = await db.query(
      `SELECT payroll_records.*,
         applicants.name AS applicant_name,
         applicants.email AS applicant_email,
         applicants.phone AS applicant_phone,
         applicants.location AS applicant_location,
         applicants.bpo_status AS recruitment_stage
       FROM payroll_records
       LEFT JOIN applicants ON applicants.id = payroll_records.applicant_id
       WHERE payroll_records.id = $1`,
      [id]
    );
    return rows[0];
  },

  async create({
    applicant_id,
    employee_code,
    position,
    department,
    role_group,
    account_campaign,
    site_location,
    shift_schedule,
    employment_type,
    base_salary,
    monthly_basic,
    night_diff,
    allowances,
    bonuses,
    sss_deduction,
    philhealth_deduction,
    pagibig_deduction,
    tax_withholding,
    bank_account,
    sync_source,
  }) {
    const { rows } = await db.query(
      `INSERT INTO payroll_records (
         applicant_id, employee_code, position, department, role_group,
         account_campaign, site_location, shift_schedule, employment_type,
         base_salary, monthly_basic, night_diff, allowances, bonuses,
         sss_deduction, philhealth_deduction, pagibig_deduction, tax_withholding,
         bank_account, sync_source
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING *`,
      [
        applicant_id,
        employee_code,
        position,
        department ?? "BPO Operations",
        role_group ?? "Employee",
        account_campaign ?? "General Operations",
        site_location ?? "BGC Taguig Hub",
        shift_schedule ?? "Night Shift (9PM–6AM)",
        employment_type ?? "Regular Full-Time",
        base_salary,
        monthly_basic ?? 0,
        night_diff ?? 0,
        allowances ?? 0,
        bonuses ?? 0,
        sss_deduction ?? 0,
        philhealth_deduction ?? 0,
        pagibig_deduction ?? 0,
        tax_withholding ?? 0,
        bank_account ?? "BDO Payroll •••• 4012",
        sync_source ?? "ATS Direct Sync",
      ]
    );
    return rows[0];
  },

  async update(id, fields) {
    const current = await this.getById(id);
    if (!current) return null;
    const { rows } = await db.query(
      `UPDATE payroll_records
       SET position = $1,
           base_salary = $2,
           status = $3,
           department = $4,
           role_group = $5,
           account_campaign = $6,
           site_location = $7,
           shift_schedule = $8
       WHERE id = $9
       RETURNING *`,
      [
        fields.position ?? current.position,
        fields.base_salary ?? current.base_salary,
        fields.status ?? current.status,
        fields.department ?? current.department,
        fields.role_group ?? current.role_group,
        fields.account_campaign ?? current.account_campaign,
        fields.site_location ?? current.site_location,
        fields.shift_schedule ?? current.shift_schedule,
        id,
      ]
    );
    return rows[0];
  },

  async remove(id) {
    await db.query("DELETE FROM payroll_records WHERE id = $1", [id]);
  },
};

export default PayrollRecord;
