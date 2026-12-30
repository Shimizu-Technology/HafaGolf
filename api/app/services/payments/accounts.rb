# frozen_string_literal: true

module Payments
  # Finds the processor account a checkout was made with. An organization can change accounts,
  # and a checkout can only be read or closed by the one that made it.
  module Accounts
    module_function

    # Call it inside the organization's tenant scope: its settings can't be read outside it.
    # `origin` is nil for a checkout from before it was saved. Then every account it could be is given.
    def for(organization, origin)
      platform = OrganizationPaymentConfig.new(payment_mode: "platform_collect", processor_provider: "stripe")
      [Resolver.for(organization), Resolver.for(organization, config: platform)]
        .select { |adapter| adapter.configured? && (origin.nil? || adapter.account_origin == origin) }
        .uniq(&:account_origin)
    end
  end
end
