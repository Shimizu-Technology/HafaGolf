# frozen_string_literal: true

# Current attributes for request-scoped data
# Used for multi-tenancy and auth context
class Current < ActiveSupport::CurrentAttributes
  attribute :organization
  attribute :tenant_host
  attribute :user
  attribute :tournament
  attribute :amount_views # See EntryAmounts.
  # Set when an organizer records a payment by hand and the golfer's open checkout could not be closed.
  # The money is in their hand, so it is saved anyway and the open checkout is listed for them.
  attribute :open_checkout_allowed

  def organization=(org)
    super
    # Could add organization-scoped logging here
  end

  def user=(usr)
    super
    # Could add user-scoped logging here
  end
end
