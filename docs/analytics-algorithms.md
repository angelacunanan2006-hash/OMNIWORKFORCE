# OmniWorkforce Analytics: Algorithms and Methods

This document explains every algorithm behind the **Data Analysis & AI Insights** page, so each
number on screen can be traced to a formula. The pure math lives in
`backend/services/analytics-algorithms.js` (unit-tested in `analytics-algorithms.test.js`); the
data queries and role rules live in `backend/services/analytics.service.js`.

Run the tests with `npm test`.

## Design principles

- **Explainable first.** Every score, flag and forecast comes from a standard, citable statistical
  method, and the UI shows the inputs (score parts, which methods flagged a record, forecast range).
- **AI where it helps, not where it hides.** The algorithms compute the facts. Gemini only turns
  already-aggregated, PII-free numbers into a written briefing, and a rule-based briefing is used
  automatically when no `GEMINI_API_KEY` is set or the model call fails.
- **Role-scoped (RBAC).** Pipeline analytics need Admin, Recruiters & HR, Recruitment or Payroll.
  Payroll analytics need Admin or Payroll. Everyone sees Main Board analytics.
- **Honest about small data.** Methods that need more data (forecasts, outlier tests) say so instead
  of guessing.

## 1. Weighted candidate readiness score (explainable)

`score = stage (0-50) + job-posting match (0-20) + profile completeness (0-20) + payroll sync (0-10)`

Each candidate's four parts are returned and shown under the score. Completeness is 5 points for each
of email, phone, location and notes. Posting match is 20 when the candidate is linked to a job
posting and 5 otherwise.

## 2. Hiring funnel and bottleneck detection

Candidates are bucketed into pending, interview, approval, verified (hired) and rejected from their
`bpo_status`. Conversion rates are computed between stages, and the **bottleneck** is the non-final
stage that holds the most active candidates.

## 3. Referral Force effectiveness (Wilson score)

For each referrer (`applicants.referred_by`), the hire rate is `hired / referred`. Ranking by raw rate
rewards luck (1 hire from 1 referral = 100%), so referrers are ranked by the **lower bound of the 95%
Wilson score interval**:

```
p = hired / n,  z = 1.96
low = ( p + z^2/2n - z * sqrt( p(1-p)/n + z^2/4n^2 ) ) / ( 1 + z^2/n )
```

The lower bound is the rate we can be about 95% confident the referrer really achieves. It prefers
consistent performers with more evidence. Only the role and numeric id of the referrer is shown (no
email or name).

## 4. Payroll anomaly detection (three methods, 2-of-3 consensus)

Applied to each record's gross pay per cut-off:

| Method | Rule | Why |
| --- | --- | --- |
| Z-score | abs(z) >= 1.5 | Classic and familiar, but distorted by the outlier itself and capped at sqrt(n-1) with the population standard deviation used here (e.g. it can never exceed 2.0 when n = 5). |
| Modified Z-score (MAD) | abs(0.6745 * (x - median) / MAD) >= 3.5 | Robust: median-based (Iglewicz and Hoaglin, 1993). Falls back to mean absolute deviation when MAD is 0. |
| Tukey IQR fence | x < Q1 - 1.5*IQR or x > Q3 + 1.5*IQR | Robust, distribution-free (Tukey, 1977). |

A record is an outlier when **at least 2 of 3** methods agree. Samples under 4 records are never
flagged because quartiles and MAD are meaningless there.

**Peer groups.** Pay differs by role, so staff are compared with their own role group once it has 5 or
more members; smaller groups are compared with the whole organization. The result says which baseline
was used.

A flag means *statistically unusual*, not *wrong* (a site manager legitimately earns more than an agent).
Each flag includes a plain-language reason. Records whose payroll status is not Auto-Synced are flagged
separately as **Pending Sync**.

## 5. Payroll run trend, change detection and forecast

From finalized (**Paid**) payroll runs and their payslips:

- Total net payout per run and the percent change versus the previous run.
- **Per-employee change flags:** net pay moving by 15% or more between the two latest paid runs.
- **Forecast:** ordinary least squares on the run totals, with a 95% **prediction interval** using the
  Student-t critical value for `n - 2` degrees of freedom (so a 3-run fit has a very wide band).
  Confidence is a simple rule of thumb defined by this project (not a standard statistic): `low` below
  5 runs, `high` only with 6+ runs and R-squared >= 0.7, otherwise `medium`.
  Nothing is forecast until there are 3 paid runs.

Limitation: the forecast is on **total** net pay, so headcount changes move it too.

## 6. Main Board time-decay engagement

`score = ((weighted reactions + 1) / (age_hours + 2)^0.55) * 10`, where reactions are weighted by type
(like 1.0, love 1.4, celebrate 1.5, insightful 2.0, support 1.3, fire 1.6). Newer, higher-signal posts
rank higher while older posts decay smoothly.

## 7. AI briefing and privacy

The briefing receives only aggregates (counts, rates, per-run totals, statistics). It never receives
names, emails, phone numbers, government IDs, employee codes or referrer identities.

### How the briefing is produced

1. `analytics-brief.js` builds a **deterministic briefing** from the analytics snapshot. It is pure
   code (no database, no network), so it is unit-tested and is always available.
2. The selected tab (**focus**) decides what is shown. The Payroll tab contains only payroll findings,
   the Hiring tab only hiring findings, and so on. A role that cannot see an area falls back to the
   combined view.
3. When a Gemini key is configured, the model receives the aggregate metrics **and** the deterministic
   findings as "verified findings". It may prioritise, connect and explain them, but is instructed to
   use only numbers that appear in the data. If the model fails or returns an empty or malformed
   answer, the deterministic briefing is returned instead.
4. Data-quality **caveats** always come from the deterministic engine, never from the model.

### Quality rules the briefing follows

| Rule | Why |
| --- | --- |
| Plain language ("unusually high", "typical payslip", "middle half of payslips") instead of z-scores and standard deviation | Readers are HR and payroll staff, not statisticians |
| Every finding carries an exact figure from the data | Makes each claim checkable |
| Actions say who, what and how many ("Payroll: verify the 1 unusual payslip...") | A recommendation without an owner is not actionable |
| A tied backlog is reported as "spread evenly", and "most" is used only for a real majority (over 50%) | Avoids over-claiming |
| Small samples (under 5 payroll records, under 10 candidates, under 5 referrals) and missing peer groups are reported as caveats | Honest about the limits of the statistics |
| The response states its source (statistical engine or Gemini), its focus and its time | The reader can tell how the text was produced and whether it is current |
| Switching tabs refreshes an already-visible briefing | The text never contradicts the selected tab |
