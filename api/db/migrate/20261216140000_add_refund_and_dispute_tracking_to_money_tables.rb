# frozen_string_literal: true

class AddRefundAndDisputeTrackingToMoneyTables < ActiveRecord::Migration[8.1]
  def change
    # Donations: add Stripe refund ID / reason / actor, idempotency map, and dispute tracking
    add_column :donations, :stripe_refund_id, :string
    add_column :donations, :refund_reason, :string
    add_column :donations, :refunded_by_id, :bigint
    add_column :donations, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :donations, :dispute_id, :string
    add_column :donations, :dispute_status, :string
    add_column :donations, :dispute_amount_cents, :integer, default: 0, null: false
    add_column :donations, :disputed_at, :datetime
    add_check_constraint :donations, "dispute_amount_cents >= 0", name: "donations_dispute_amount_non_negative"
    add_check_constraint :donations, "jsonb_typeof(stripe_refund_ids) = 'object'", name: "donations_stripe_refund_ids_object"

    # Golfers: add refund idempotency map and dispute tracking
    add_column :golfers, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :golfers, :dispute_id, :string
    add_column :golfers, :dispute_status, :string
    add_column :golfers, :dispute_amount_cents, :integer, default: 0, null: false
    add_column :golfers, :disputed_at, :datetime
    add_check_constraint :golfers, "dispute_amount_cents >= 0", name: "golfers_dispute_amount_non_negative"
    add_check_constraint :golfers, "jsonb_typeof(stripe_refund_ids) = 'object'", name: "golfers_stripe_refund_ids_object"

    # Registrations: add refund idempotency map and dispute tracking
    add_column :registrations, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :registrations, :dispute_id, :string
    add_column :registrations, :dispute_status, :string
    add_column :registrations, :dispute_amount_cents, :integer, default: 0, null: false
    add_column :registrations, :disputed_at, :datetime
    add_check_constraint :registrations, "dispute_amount_cents >= 0", name: "registrations_dispute_amount_non_negative"
    add_check_constraint :registrations, "jsonb_typeof(stripe_refund_ids) = 'object'", name: "registrations_stripe_refund_ids_object"

    # Sponsors: add Stripe refund ID / reason / actor, idempotency map, and dispute tracking
    add_column :sponsors, :stripe_refund_id, :string
    add_column :sponsors, :refund_reason, :string
    add_column :sponsors, :refunded_by_id, :bigint
    add_column :sponsors, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :sponsors, :dispute_id, :string
    add_column :sponsors, :dispute_status, :string
    add_column :sponsors, :dispute_amount_cents, :integer, default: 0, null: false
    add_column :sponsors, :disputed_at, :datetime
    add_check_constraint :sponsors, "dispute_amount_cents >= 0", name: "sponsors_dispute_amount_non_negative"
    add_check_constraint :sponsors, "jsonb_typeof(stripe_refund_ids) = 'object'", name: "sponsors_stripe_refund_ids_object"

    # Raffle tickets: add cent-exact refund tracking, refund idempotency map, origin, and dispute tracking
    add_column :raffle_tickets, :refund_amount_cents, :integer, default: 0, null: false
    add_column :raffle_tickets, :refunded_at, :datetime
    add_column :raffle_tickets, :stripe_refund_id, :string
    add_column :raffle_tickets, :stripe_account_origin, :string
    add_column :raffle_tickets, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :raffle_tickets, :dispute_id, :string
    add_column :raffle_tickets, :dispute_status, :string
    add_column :raffle_tickets, :dispute_amount_cents, :integer, default: 0, null: false
    add_column :raffle_tickets, :disputed_at, :datetime
    add_check_constraint :raffle_tickets, "refund_amount_cents >= 0", name: "raffle_tickets_refund_amount_non_negative"
    add_check_constraint :raffle_tickets, "dispute_amount_cents >= 0", name: "raffle_tickets_dispute_amount_non_negative"
    add_check_constraint :raffle_tickets, "jsonb_typeof(stripe_refund_ids) = 'object'", name: "raffle_tickets_stripe_refund_ids_object"

    reversible do |dir|
      dir.up do
        # Run inside platform RLS bypass (transaction-scoped) so FORCE ROW LEVEL SECURITY never hides existing rows.
        execute "SET LOCAL app.rls_bypass = 'on'"
        execute <<~SQL
          UPDATE raffle_tickets rt
          SET stripe_account_origin = CASE
            WHEN opc.payment_mode = 'client_processor' THEN 'client_processor:' || t.organization_id::text
            WHEN COALESCE(opc.test_mode, FALSE) THEN 'platform_test'
            ELSE 'platform_live'
          END
          FROM tournaments t
          LEFT JOIN organization_payment_configs opc ON opc.organization_id = t.organization_id
          WHERE rt.tournament_id = t.id
            AND rt.stripe_payment_intent_id IS NOT NULL
            AND rt.stripe_account_origin IS NULL
        SQL
      end
    end
  end
end
