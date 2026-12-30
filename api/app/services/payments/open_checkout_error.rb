# frozen_string_literal: true

module Payments
  # Raised when an entry would change while someone can still pay for it as it was.
  class OpenCheckoutError < StandardError
    attr_reader :record_class, :record_id, :organization_id, :reason

    def initialize(record, reason)
      @record_class = record.class
      @record_id = record.id
      @organization_id = record.tournament.organization_id
      @reason = reason
      super("#{record.class.name} #{record.id} has an open payment attempt")
    end

    def record_key = [record_class.name, record_id]
    def paid_by_hand? = reason == :paid_by_hand
  end
end
