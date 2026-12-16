# frozen_string_literal: true

class AddConcurrentIndexesToMoneyTables < ActiveRecord::Migration[8.1]
  disable_ddl_transaction!

  def change
    add_index :donations, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true
    add_index :donations, :dispute_id, where: "dispute_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true

    add_index :golfers, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true
    add_index :golfers, :dispute_id, where: "dispute_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true

    add_index :registrations, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true
    add_index :registrations, :dispute_id, where: "dispute_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true

    add_index :sponsors, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true
    add_index :sponsors, :dispute_id, where: "dispute_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true

    add_index :raffle_tickets, :stripe_payment_intent_id, where: "stripe_payment_intent_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true
    add_index :raffle_tickets, :dispute_id, where: "dispute_id IS NOT NULL", algorithm: :concurrently, if_not_exists: true
  end
end
