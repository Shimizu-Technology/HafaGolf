# frozen_string_literal: true

# For the pages where golfers pay. Nobody is charged a guess.
module ChargesKnownAmounts
  private

  # True if nothing says what the entry owes, and the golfer was told so.
  def refuse_unknown_amount(cents)
    return false unless cents.nil?

    render json: { error: "The organizer has to confirm the amount for this entry before it can be paid online. Nothing was charged.",
                   code: "amount_to_check" }, status: :conflict
    true
  end
end
