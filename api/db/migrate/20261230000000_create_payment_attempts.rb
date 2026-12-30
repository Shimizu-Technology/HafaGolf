# frozen_string_literal: true

# One row per try at paying for an entry. It only adds: an empty table, its indexes and its tenant rule.
# No existing table gets a column, so the code from before it runs unchanged against it.
class CreatePaymentAttempts < ActiveRecord::Migration[8.1]
  def up
    # Foreign keys need a short lock on the tables they point at. If the site is busy, fail and retry
    # the deploy instead of making every request queue behind this one.
    execute "SET LOCAL lock_timeout = '5s'"

    create_table :payment_attempts do |t|
      t.uuid :organization_id, null: false
      t.bigint :tournament_id, null: false
      # An imported entry is a golfer and a team registration. Its attempts carry both.
      t.bigint :registration_id
      t.bigint :golfer_id
      t.string :kind, null: false
      t.string :status, null: false, default: "open"
      t.integer :amount_cents
      t.string :account_origin
      t.string :checkout_session_id
      t.string :idempotency_key, null: false
      t.jsonb :checkout_params
      t.datetime :expires_at
      t.string :closed_reason
      t.datetime :closed_at
      t.bigint :closed_by_id
      t.string :closed_by_name
      t.string :payment_intent_id
      t.integer :paid_amount_cents
      t.datetime :paid_at
      t.integer :refunded_cents, null: false, default: 0
      t.string :review_reason
      t.datetime :reviewed_at
      t.bigint :reviewed_by_id
      t.string :reviewed_by_name
      t.string :problem
      t.datetime :problem_at
      t.timestamps
    end

    # The rule itself: at most one open attempt per entry.
    add_index :payment_attempts, :registration_id, unique: true, where: "status = 'open'", name: "index_payment_attempts_one_open_per_registration"
    add_index :payment_attempts, :golfer_id, unique: true, where: "status = 'open'", name: "index_payment_attempts_one_open_per_golfer"

    add_index :payment_attempts, :checkout_session_id, unique: true, where: "checkout_session_id IS NOT NULL"
    add_index :payment_attempts, :idempotency_key, unique: true
    add_index :payment_attempts, :payment_intent_id, where: "payment_intent_id IS NOT NULL"
    add_index :payment_attempts, :registration_id
    add_index :payment_attempts, :golfer_id
    add_index :payment_attempts, :organization_id
    add_index :payment_attempts, [:tournament_id, :status]

    add_foreign_key :payment_attempts, :organizations, on_delete: :cascade
    add_foreign_key :payment_attempts, :tournaments, on_delete: :cascade
    add_foreign_key :payment_attempts, :registrations, on_delete: :nullify
    add_foreign_key :payment_attempts, :golfers, on_delete: :nullify

    add_check_constraint :payment_attempts, "kind IN ('stripe', 'external', 'simulated')", name: "chk_payment_attempts_kind"
    add_check_constraint :payment_attempts, "status IN ('open', 'paid', 'closed')", name: "chk_payment_attempts_status"

    # Only the new table, so no other table is locked for its rule.
    TenantRls.apply!(connection, only: ["payment_attempts"])
  end

  def down
    drop_table :payment_attempts, if_exists: true
  end
end
