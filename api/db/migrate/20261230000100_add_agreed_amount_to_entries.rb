# frozen_string_literal: true

# The price an entry had before an organizer recorded a payment for it. `payment_amount_cents` then holds
# what was taken, and this one puts the price back if the payment is undone. It only adds: both columns
# start empty, and the code from before it never reads them.
class AddAgreedAmountToEntries < ActiveRecord::Migration[8.1]
  def up
    # The change itself is instant, but it needs the table for a moment. If the site is busy, fail and retry.
    execute "SET LOCAL lock_timeout = '5s'"
    add_column :golfers, :agreed_amount_cents, :integer
    add_column :registrations, :agreed_amount_cents, :integer
  end

  def down
    remove_column :registrations, :agreed_amount_cents, if_exists: true
    remove_column :golfers, :agreed_amount_cents, if_exists: true
  end
end
