import db from "../config/db.js";

const Applicant = {
  async getAll({ limit = null, offset = 0 } = {}) {
    const { rows } = await db.query(
      `SELECT applicants.*, job_postings.title AS posting_title,
         job_postings.department AS posting_department,
         referrer.email AS referred_by_email,
         referrer.role AS referred_by_role
       FROM applicants
       LEFT JOIN job_postings ON job_postings.id = applicants.job_posting_id
       LEFT JOIN users AS referrer ON referrer.id = applicants.referred_by
       ORDER BY applicants.created_at DESC, applicants.id DESC
       LIMIT $1::bigint OFFSET $2::bigint`,
      [limit, offset]
    );
    return rows;
  },

  async count() {
    const { rows } = await db.query("SELECT COUNT(*)::int AS n FROM applicants");
    return rows[0].n;
  },

  async getById(id) {
    const { rows } = await db.query(
      `SELECT applicants.*, job_postings.title AS posting_title,
         job_postings.department AS posting_department,
         referrer.email AS referred_by_email,
         referrer.role AS referred_by_role
       FROM applicants
       LEFT JOIN job_postings ON job_postings.id = applicants.job_posting_id
       LEFT JOIN users AS referrer ON referrer.id = applicants.referred_by
       WHERE applicants.id = $1`,
      [id]
    );
    return rows[0];
  },

  async create({ name, email, phone, location, notes, job_offer, salary, referred_by, job_posting_id }) {
    const { rows } = await db.query(
      `INSERT INTO applicants (name, email, phone, location, notes, job_offer, salary, referred_by, job_posting_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        name,
        email,
        phone || null,
        location || null,
        notes || null,
        job_offer,
        salary,
        referred_by,
        job_posting_id || null,
      ]
    );
    return rows[0];
  },

  // Matches the "Advance Stage" button in the frontend
  async update(id, { bpo_status, payout_status, job_posting_id, phone, location, notes }) {
    const current = await this.getById(id);
    if (!current) return null;
    const { rows } = await db.query(
      `UPDATE applicants
       SET bpo_status = $1, payout_status = $2, job_posting_id = $3,
           phone = $4, location = $5, notes = $6
       WHERE id = $7 RETURNING *`,
      [
        bpo_status ?? current.bpo_status,
        payout_status ?? current.payout_status,
        job_posting_id === undefined ? current.job_posting_id : job_posting_id || null,
        phone === undefined ? current.phone : phone,
        location === undefined ? current.location : location,
        notes === undefined ? current.notes : notes,
        id,
      ]
    );
    return rows[0];
  },

  async remove(id) {
    await db.query("DELETE FROM applicants WHERE id = $1", [id]);
  },
};

export default Applicant;
