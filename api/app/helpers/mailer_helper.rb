module MailerHelper
  def darken_color(hex_color, percent)
    hex = hex_color.to_s.gsub('#', '')
    return '#000000' if hex.length != 6 || !hex.match?(/\A[0-9A-Fa-f]{6}\z/)

    r = [hex[0..1].to_i(16) * (100 - percent) / 100, 0].max
    g = [hex[2..3].to_i(16) * (100 - percent) / 100, 0].max
    b = [hex[4..5].to_i(16) * (100 - percent) / 100, 0].max
    "#%02x%02x%02x" % [r, g, b]
  end

  # What a golfer still has to pay. An amount already paid, or nothing to pay, is never tentative.
  def amount_due_text(dollars, golfer)
    written = "$#{sprintf('%.2f', dollars)}"
    golfer.payment_status == "paid" || !dollars.positive? ? written : golfer.tournament.price_text(written)
  end

  # The same, for an amount in very large type: the word after it is set small.
  def large_amount_due(dollars, golfer)
    amount, word = amount_due_text(dollars, golfer).split(" ", 2)
    word ? safe_join([amount, " ", tag.span(word, style: "font-size: 16px; font-weight: normal;")]) : amount
  end
end
