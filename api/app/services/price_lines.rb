# frozen_string_literal: true

# Splits what an entry owes into the entry itself and its extras. The lines always add up to the amount due.
class PriceLines
  Line = Struct.new(:kind, :name, :description, :quantity, :unit_price_cents, keyword_init: true) do
    def total_cents = quantity * unit_price_cents

    def as_json(*)
      { kind: kind, name: name, quantity: quantity, total_cents: total_cents }
    end
  end

  def self.for(record)
    due = record.amount_due_cents
    items = record.golfer_add_ons.loaded? ? record.golfer_add_ons.to_a : record.golfer_add_ons.includes(:tournament_add_on).to_a
    extras = items.select { |item| item.quantity.to_i.positive? }.map do |item|
      add_on = item.tournament_add_on
      Line.new(kind: "extra", name: add_on&.name.presence || "Add-On", description: add_on&.description.presence,
               quantity: item.quantity, unit_price_cents: item.unit_price_cents.to_i)
    end
    entry_cents = due - extras.sum(&:total_cents)
    entry_cents, extras = due, [] if entry_cents.negative?

    [Line.new(kind: "entry", name: "Entry", quantity: 1, unit_price_cents: entry_cents), *extras]
  end
end
