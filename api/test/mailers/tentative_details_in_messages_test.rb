# frozen_string_literal: true

require "test_helper"

# While an event's date or price is marked tentative, every email and text that gives it says so (issue #70).
class TentativeDetailsInMessagesTest < ActionMailer::TestCase
  DATE = "2027-05-15"
  LONG_DATE = "May 15, 2027"

  setup do
    @event = tournaments(:tournament_one)
    @event.update!(event_date: DATE, check_in_time: "11:00 am", status: "closed", registration_open: false, sponsor_edit_deadline: nil)
    @golfer = golfers(:confirmed_unpaid)
    @golfer.update_columns(partner_name: "Sample Partner", partner_email: "partner@example.test", partner_phone: "+16715550102",
                           phone: "+16715550101", payment_type: "swipe_simple", payment_amount_cents: 15_000)
    @golfer.generate_payment_token!
    @sponsor = @event.sponsors.create!(name: "Sample Sponsor", tier: "gold", login_email: "sponsor@example.test", slot_count: 2)
  end

  test "a tentative date says so in every email that gives it" do
    tentative(date: true)
    dated_emails.each { |name, body| assert_includes body, "#{LONG_DATE} (tentative)", name }
    assert_includes GolferMailer.confirmation_with_payment_email(golfer).body.decoded, "#{LONG_DATE} (tentative)"
    assert_includes reminder, "#{LONG_DATE} (tentative)"

    link = SponsorMailer.access_link(sponsor, "sample-token")
    [link.html_part, link.text_part].each { |part| assert_includes part.body.decoded, "11:00 am on #{LONG_DATE} (tentative)" }
  end

  test "a deadline the organizer set for sponsors is not the event's date" do
    tentative(date: true)
    @event.update!(sponsor_edit_deadline: Time.zone.local(2027, 5, 1, 17))
    link = SponsorMailer.access_link(sponsor, "sample-token")
    [link.html_part, link.text_part].each do |part|
      assert_includes part.body.decoded, "May 1, 2027 at 5:00 PM"
      assert_not_includes part.body.decoded, "(tentative)"
    end
  end

  test "a tentative price says so wherever an amount is still owed, and not beside the date" do
    tentative(price: true)
    owed_emails.each do |name, body|
      body = ActionController::Base.helpers.strip_tags(body) # The word is set small after a large amount.
      assert_includes body, "$150.00 (tentative)", name
      assert_equal body.scan("$150.00").size, body.scan("(tentative)").size, name
    end
  end

  test "an amount already paid is a fact" do
    tentative(price: true)
    @golfer.update_columns(payment_status: "paid", payment_method: "cash", payment_amount_cents: 15_000)
    paid = %i[confirmation_email payment_confirmation_email confirmation_with_payment_email].map { |name| GolferMailer.public_send(name, golfer) }
    paid += [AdminMailer.notify_payment_received(golfer), AdminMailer.notify_new_registration_with_payment(golfer)]
    paid.each do |mail|
      assert_includes mail.body.decoded, "$150.00", mail.subject
      assert_not_includes mail.body.decoded, "(tentative)", mail.subject
    end
  end

  test "the text to a golfer and a partner says a tentative date is one" do
    tentative(date: true, price: true)
    assert_equal ["You're registered for #{@event.name}! #{LONG_DATE} (tentative) at", "#{@golfer.name} registered you for #{@event.name}! #{LONG_DATE} (tentative) at"],
                 texts.map { |text| text[/\A.*? at/] }
  end

  test "a price made of parts marks the entry, not the extras" do
    tentative(price: true)
    mulligan = TournamentAddOn.create!(tournament: @event, name: "Mulligan", price_cents: 1_000, category: "mulligans")
    @golfer.golfer_add_ons.create!(tournament_add_on: mulligan, quantity: 1, unit_price_cents: 1_000)
    link = -> { ActionController::Base.helpers.strip_tags(GolferMailer.payment_link_email(golfer).body.decoded).squish }
    assert_includes link.call, "Amount Due $150.00 (tentative) Entry: $140.00 (tentative) Mulligan: $10.00 "

    @golfer.update_columns(payment_amount_cents: 1_000) # The extra is all there is to pay, so the entry is free.
    assert_includes link.call, "Entry: $0.00 Mulligan: $10.00 "
    @golfer.update_columns(payment_amount_cents: 15_000)
    tentative
    assert_includes link.call, "Amount Due $150.00 Entry: $140.00 Mulligan: $10.00 "
  end

  test "a text to someone on the waitlist says so, and no longer than the one it replaces" do
    [{}, { date: true, price: true }].each do |switches|
      tentative(**switches)
      @golfer.update_columns(registration_status: "confirmed")
      confirmed = texts
      @golfer.update_columns(registration_status: "waitlist")
      day = switches[:date] ? "#{LONG_DATE} (tentative)" : LONG_DATE
      waiting = texts
      assert_match(/\AYou're on the waitlist for #{@event.name}! #{Regexp.escape(day)} at #{@event.location_name}\./, waiting.first)
      assert_match(/\A#{@golfer.name} put you on the waitlist for #{@event.name}! #{Regexp.escape(day)} at #{@event.location_name}\./, waiting.last)
      waiting.zip(confirmed).each do |text, before|
        assert_not_includes text, "registered"
        assert_not_includes text, "Check-in"
        assert_operator text.size, :<=, before.size
      end
    end
  end

  test "a partner's email says waitlist when the golfer is on it, with nothing to check in for or pay" do
    # The organizer's own words are for people who are coming, and often say when to check in and how to pay.
    @event.update!(tournament_info: "Check in by 10:30 am. Pay at the desk.", registration_time: "11:00 am", start_time: "12:30 pm")
    read = lambda do
      mail = GolferMailer.partner_confirmation_email(golfer)
      [mail.subject, *[mail.html_part, mail.text_part].map { |part| CGI.unescapeHTML(ActionController::Base.helpers.strip_tags(part.body.decoded)).squish }]
    end

    @golfer.update_columns(registration_status: "waitlist")
    subject, *bodies = read.call
    assert_equal "#{@event.name} — You're on the Waitlist", subject
    bodies.each do |body|
      assert_includes body, "#{@golfer.name} has put you on the waitlist as their playing partner for #{@event.name}."
      assert_includes body, "We'll let #{@golfer.name} know if a spot opens up."
      assert_includes body, LONG_DATE
      assert_no_match(/registered|check.?in|\bpay|all set|see you/i, body)
    end

    @golfer.update_columns(registration_status: "confirmed")
    subject, *bodies = read.call
    assert_equal "#{@event.name} — You've Been Registered!", subject
    bodies.each do |body|
      ["has registered you as their playing partner", "Payment is being handled by your team captain", "Check in by 10:30 am.", "See you on the course!"].each { |words| assert_includes body, words }
      assert_no_match(/waitlist/i, body)
    end
  end

  # For events without the switches, texts, the sponsor deadline, the card payment confirmation and the reminder used to
  # give the day as it was saved, "2027-05-15". The other emails guessed a day for words like "To be decided".
  test "every message writes the day the same way, and leaves words as they are" do
    tentative
    { DATE => LONG_DATE, LONG_DATE => LONG_DATE, "To be decided" => "To be decided", "2027-02-31" => "2027-02-31" }.each do |saved, written|
      @event.update_columns(event_date: saved)
      texts.each { |text| assert_includes text, "! #{written} at " }
      link = SponsorMailer.access_link(sponsor, "sample-token")
      [link.html_part, link.text_part].each { |part| assert_includes part.body.decoded, "11:00 am on #{written}" }
      [GolferMailer.confirmation_with_payment_email(golfer).body.decoded, reminder].each { |body| assert_includes body, ">#{written}</td>" }
      dated_emails.each { |name, body| assert_match(/#{written}(<|$| \|)/, body, name) }
    end
    tentative(date: true)
    @event.update_columns(event_date: "To be decided")
    dated_emails.each { |name, body| assert_includes body, "To be decided (tentative)", name }
  end

  test "an event without a day says so" do
    [nil, ""].each do |blank|
      @event.update_columns(event_date: blank)
      dated_emails.each { |name, body| assert_match(/TB[AD]/, body, name) }
    end
  end

  test "nothing says tentative without the switches, once play starts, or when there is no date" do
    [
      -> { tentative },
      -> { tentative(date: true, price: true) && @event.update_columns(status: "in_progress") },
      -> { @event.update_columns(status: "completed") },
      -> { tentative(date: true) && @event.update_columns(status: "closed", event_date: nil) }
    ].each_with_index do |change, index|
      change.call
      link = SponsorMailer.access_link(sponsor, "sample-token")
      messages = dated_emails.values + owed_emails.values + texts + [reminder, link.html_part.body.decoded, link.text_part.body.decoded]
      messages.each { |body| assert_not_includes body, "tentative", "case #{index}" }
    end
  end

  private

  def tentative(date: false, price: false)
    @event.update!(config: (@event.config || {}).merge("tentative_date" => date, "tentative_price" => price))
  end

  def golfer = Golfer.find(@golfer.id)
  def sponsor = Sponsor.find(@sponsor.id)

  def dated_emails
    partner = GolferMailer.partner_confirmation_email(golfer)
    %i[confirmation_email promotion_email payment_confirmation_email payment_link_email]
      .to_h { |name| [name, GolferMailer.public_send(name, golfer).body.decoded] }
      .merge(partner_html: partner.html_part.body.decoded, partner_text: partner.text_part.body.decoded)
  end

  def owed_emails
    %i[confirmation_email promotion_email payment_link_email]
      .to_h { |name| [name, GolferMailer.public_send(name, golfer).body.decoded] }
      .merge(notify_new_registration_pending_payment: AdminMailer.notify_new_registration_pending_payment(golfer).body.decoded)
  end

  def reminder
    html = nil
    previous, ENV["RESEND_API_KEY"] = ENV["RESEND_API_KEY"], "test_resend_key"
    answer = Struct.new(:parsed_response).new({})
    replacing(Resend::Emails, :send, ->(payload) { html = payload.fetch(:html); answer }) { TournamentMailer.reminder_email(golfer) }
    html
  ensure
    ENV["RESEND_API_KEY"] = previous
  end

  def texts
    sent = []
    replacing(SmsService, :send_sms, ->(message:, **) { sent << message }) { SmsService.send_registration_confirmation(golfer) }
    sent
  end

  def replacing(owner, name, stand_in)
    original = owner.method(name)
    owner.define_singleton_method(name, &stand_in)
    yield
  ensure
    owner.define_singleton_method(name, original)
  end
end
