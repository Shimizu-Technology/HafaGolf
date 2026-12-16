# frozen_string_literal: true

class AddRefundAndDisputeTrackingToMoneyTables < ActiveRecord::Migration[8.1]
  def change
    # Donations: add refund attribution, idempotent refund map, dispute tracking, and PI index
    add_column :donations, :stripe_refund_id, :string
    add_column :donations, :refund_reason, :text
    add_column :donations, :refunded_by_id, :bigint
    add_column :donations, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :donations, :dispute_id, :string
    add_column :donations, :dispute_status, :string
    add_column :donations, :disputed_at, :datetime
    add_index :donations, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL"
    add_index :donations, :dispute_id, where: "dispute_id IS NOT NULL"

    # Golfers: add idempotent refund map, dispute tracking, and PI index
    add_column :golfers, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :golfers, :dispute_id, :string
    add_column :golfers, :dispute_status, :string
    add_column :golfers, :disputed_at, :datetime
    add_index :golfers, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL"
    add_index :golfers, :dispute_id, where: "dispute_id IS NOT NULL"

    # Registrations: add idempotent refund map, dispute tracking, and PI index
    add_column :registrations, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :registrations, :dispute_id, :string
    add_column :registrations, :dispute_status, :string
    add_column :registrations, :disputed_at, :datetime
    add_index :registrations, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL"
    add_index :registrations, :dispute_id, where: "dispute_id IS NOT NULL"

    # Sponsors: add refund attribution, idempotent refund map, dispute tracking, and PI index
    add_column :sponsors, :stripe_refund_id, :string
    add_column :sponsors, :refund_reason, :text
    add_column :sponsors, :refunded_by_id, :bigint
    add_column :sponsors, :stripe_refund_ids, :jsonb, default: {}, null: false
    add_column :sponsors, :dispute_id, :string
    add_column :sponsors, :dispute_status, :string
    add_column :sponsors, :disputed_at, :datetime
    add_index :sponsors, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL"
    add_index :sponsors, :dispute_id, where: "dispute_id IS NOT NULL"

    # Raffle tickets: add refund/dispute timestamps & IDs, and PI index
    add_column :raffle_tickets, :refunded_at, :datetime
    add_column :raffle_tickets, :stripe_refund_id, :string
    add_column :raffle_tickets, :dispute_id, :string
    add_column :raffle_tickets, :dispute_status, :string
    add_column :raffle_tickets, :disputed_at, :datetime
    add_index :raffle_tickets, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL"
    add_index :raffle_tickets, :dispute_id, where: "dispute_id IS NOT NULL"
  end
end
