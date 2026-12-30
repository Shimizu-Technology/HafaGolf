# frozen_string_literal: true

# Who may see money on an entry. Golfer rows, team rows, the event page, the live updates and the activity log ask here.
#
# - People who see the finances see every amount.
# - They also see the card processor's references. Nobody else does.
# - People who take payments at the desk see what an unpaid entry owes, and never what was paid, refunded or disputed.
# - Every other staff member sees no amount.
# - Nobody signed in means someone's own entry, or a notice from the card processor. Nothing is hidden there.
module EntryAmounts
  RECORDED = %i[payment_amount_cents booked_amount_cents amount_to_confirm_cents refund_amount_cents add_ons_total_cents].freeze
  REFERENCES = %i[stripe_refund_id stripe_account_origin].freeze
  LOGGED_REFERENCE = /\b(?:test_)?(?:pi|cs|re|ch|py|pyr|dp|du|acct|evt)_\w+/
  ADD_ON_PRICES = %i[unit_price_cents line_total_cents].freeze

  # :all, :owed or :none. Asked once per event in a request, because a list asks for every row.
  def self.view_for(user, tournament, organization = tournament&.organization)
    return :all if user.nil?

    Current.amount_views ||= {}
    Current.amount_views[[user.id, organization&.id, tournament&.id]] ||= begin
      can = ->(capability) { user.can?(capability, organization: organization, tournament: tournament) }
      if can.(:view_reports) || can.(:manage_finances) then :all
      elsif can.(:verify_door_payment) || can.(:check_in) then :owed
      else :none
      end
    end
  end

  # `row` without the amounts this view doesn't include. Whether an entry is paid stays.
  def self.visible(row, view)
    return row if view == :all

    hidden = RECORDED + REFERENCES
    hidden += [:amount_due_cents] unless view == :owed && PaidAmount::NOT_PAID.include?(row[:payment_status])
    row = row.except(*hidden)
    row[:add_ons] = row[:add_ons].map { |item| item.except(*ADD_ON_PRICES) } if row[:add_ons]
    row
  end

  # An activity log's text or details without the amounts and processor references in them.
  def self.without_amounts(logged)
    case logged
    when String then logged.gsub(/\$\d[\d,]*(\.\d+)?/, "[amount hidden]").gsub(LOGGED_REFERENCE, "[reference hidden]")
    when Array then logged.map { |item| without_amounts(item) }
    when Hash then logged.reject { |key, _| key.to_s.match?(/cents|amount|intent|session|(refund|dispute|charge)_id|stripe/) }.transform_values { |value| without_amounts(value) }
    else logged
    end
  end

  # For the serializers of golfers and teams. `amounts: :all` is for the live updates, which are filtered per stream.
  module Row
    def attributes(*)
      EntryAmounts.visible(super, instance_options[:amounts] || EntryAmounts.view_for(Current.user, object.tournament))
    end
  end
end
