-- ISO consultation bookings (worker/consult.js). Apply with:
--   npx wrangler d1 migrations apply qmstools --remote
-- Personal data added: per booking, the account it belongs to, the chosen topic, the visitor's
-- question and contact name/phone (deleted 90 days after the meeting), company name, city and
-- GSTIN/CIN/Udyam (kept for invoices), the meeting link and the Razorpay order/payment ids.

-- Times the consultant offers, set by the admin. booking_id is the booking holding or using it.
CREATE TABLE consult_slots (
  id TEXT PRIMARY KEY,
  starts_at TEXT NOT NULL UNIQUE,
  minutes INTEGER NOT NULL,
  booking_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX consult_slots_start ON consult_slots (starts_at);

-- status: held (waiting for payment until hold_until), paid, done, refund_due, refunded, cancelled, expired.
CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  slot_ids TEXT NOT NULL,      -- comma-separated: one or more back-to-back one-hour slots
  user_id TEXT,
  starts_at TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  status TEXT NOT NULL,
  topic TEXT,
  details TEXT,
  contact_name TEXT,           -- erased with the question, 90 days after the meeting
  designation TEXT,
  phone TEXT,
  company_name TEXT,           -- company details are kept with the booking for invoices
  city TEXT,
  gstin TEXT,
  cin TEXT,
  udyam TEXT,
  free_hour INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  order_id TEXT UNIQUE,
  payment_id TEXT,
  hold_until TEXT,
  meet_link TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  cancelled_at TEXT,
  cancelled_by TEXT
);
CREATE INDEX bookings_user ON bookings (user_id, starts_at);
CREATE INDEX bookings_status ON bookings (status, starts_at);

-- Free first hour, once per company: SHA-256 hashes of PAN (from GSTIN), CIN/LLPIN, Udyam number,
-- normalised company name and account id. Hashes only; kept 3 years so the offer is not reused.
CREATE TABLE free_claims (
  key_hash TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX free_claims_booking ON free_claims (booking_id);
