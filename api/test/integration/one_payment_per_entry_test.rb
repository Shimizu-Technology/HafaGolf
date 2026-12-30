# frozen_string_literal: true

require "test_helper"
require "support/fake_stripe"

# An entry has at most one open payment attempt, whichever way it is paid, retried, edited or cancelled.
class OnePaymentPerEntryTest < ActionDispatch::IntegrationTest
  HOST = "one-payment.localhost"
  PLATFORM_KEY = "sk_live_platform_one_payment"
  CLIENT_KEY = "sk_live_client_one_payment"

  # After the shared setup, which signs everyone out.
  def setup
    super
    @env = %w[PLATFORM_STRIPE_SECRET_KEY PLATFORM_STRIPE_WEBHOOK_SECRET APP_ENV].index_with { |name| ENV[name] }
    ENV["PLATFORM_STRIPE_SECRET_KEY"] = PLATFORM_KEY
    ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"] = "whsec_platform_one_payment"
    ENV["APP_ENV"] = nil

    @org = Organization.create!(name: "Island Golf Club", slug: "one-payment-#{SecureRandom.hex(4)}")
    @org.organization_domains.create!(hostname: HOST, is_primary: true)
    @config = OrganizationPaymentConfig.create!(organization: @org, payment_mode: "platform_collect", processor_provider: "stripe")
    @tournament = @org.tournaments.create!(
      name: "Island Classic 2027", slug: "island-classic-2027", year: 2027, status: "open", registration_open: true, public_listed: true,
      team_size: 2, allow_partial_teams: true, capacity_unit: "players", entry_fee: 10_000
    )
    @stripe = FakeStripe.new
    authenticate_as(users(:super_admin))
  end

  teardown { @env.each { |name, value| ENV[name] = value } }

  # --- One open attempt --------------------------------------------------------

  test "pressing Pay again, on the page or on an emailed link, gives back the same checkout" do
    team = team_entry
    @stripe.use do
      pay(team)
      first = body["checkout_url"]
      pay(team)
      assert_equal first, body["checkout_url"]
      pay_by_link(team)
      assert_equal first, body["checkout_url"]
    end
    assert_equal 1, @stripe.created.size
    assert_equal 1, attempts(team).count
  end

  test "the database refuses a second open attempt for the same entry" do
    [team_entry, golfer_entry].each do |record|
      column = record.is_a?(Golfer) ? :golfer : :registration
      make = -> { PaymentAttempt.create!(organization: @org, tournament: @tournament, kind: "stripe", column => record) }
      make.call
      assert_raises(ActiveRecord::RecordNotUnique) { ActiveRecord::Base.transaction(requires_new: true) { make.call } }
    end
  end

  test "the attempt is saved before Stripe is asked, and a lost answer never makes a second checkout" do
    team = team_entry
    @stripe.fail[:lose_answer] = true
    @stripe.use do
      pay(team)
      assert_response :service_unavailable
      assert_equal "payment_retry", body["code"]
      attempt = attempts(team).open.sole
      assert_nil attempt.checkout_session_id

      pay(team)
      assert_response :success
      assert_equal attempt.reload.checkout_session_id, body["session_id"]
    end
    assert_equal 1, @stripe.created.size
    assert_equal 1, @stripe.keys.size
    expires = Time.zone.at(@stripe.created.first.params[:expires_at])
    assert_in_delta 23.hours.from_now, expires, 60, "an unanswered checkout must not stay payable"
    assert_nil attempts(team).sole.checkout_params, "contact details are only kept until Stripe answers"
  end

  test "a checkout Stripe refuses to make leaves nothing open" do
    team = team_entry
    @stripe.fail[:create] = Stripe::InvalidRequestError.new("bad email", "customer_email")
    @stripe.use { pay(team) }
    assert_response :unprocessable_entity
    assert_equal "payment_rejected", body["code"]
    assert_empty attempts(team).open

    @stripe.fail.clear
    @stripe.use { pay(team) }
    assert_response :success
  end

  test "another amount closes the open checkout first, and one that can't be closed blocks a new one" do
    team = team_entry
    @stripe.use do
      pay(team)
      # Changed behind the app's back, as an older version could.
      team.update_columns(payment_amount_cents: 7_000)
      @stripe.fail[:expire] = Stripe::APIConnectionError.new("no answer")
      pay(team)
      assert_response :conflict
      assert_equal "payment_checking", body["code"]
      assert_equal 1, @stripe.created.size
      assert_match(/didn't answer/, attempts(team).open.sole.problem)

      @stripe.fail.clear
      pay(team)
      assert_response :success
    end
    assert_equal [7_000], @stripe.payable.map(&:amount_total)
  end

  test "an imported golfer and their team registration are one entry" do
    golfer, team = imported_entry
    @stripe.use do
      pay(golfer)
      assert_equal 8_000, @stripe.created.sole.amount_total
      pay(team, token: golfer.payment_token)
      assert_equal 1, @stripe.created.size

      edit_team(team, payment_amount_cents: 6_000)
      assert_response :success
      assert_empty @stripe.payable, "the golfer's checkout was for the old price"

      pay(golfer)
      confirm(@stripe.payable.sole)
    end
    assert_equal [["paid", 6_000]] * 2, [golfer.reload, team.reload].map { |record| record.values_at(:payment_status, :payment_amount_cents) }
  end

  # --- Other accounts ----------------------------------------------------------

  test "a checkout is read and closed with the account that made it after the organization moves to its own" do
    team = team_entry
    @stripe.use do
      pay(team)
      use_client_account
      pay(team)
      assert_response :success
      assert_equal [PLATFORM_KEY, CLIENT_KEY], @stripe.created.map(&:account)
      assert_equal [CLIENT_KEY], @stripe.payable.map(&:account)
    end
  end

  test "a payment on the earlier account is found and saved instead of asking for another" do
    team = team_entry
    @stripe.use do
      pay(team)
      @stripe.pay(body["session_id"])
      use_client_account
      pay(team)
    end
    assert_response :unprocessable_entity
    assert_equal "already_paid", body["code"]
    assert_equal ["paid", "platform_live"], team.reload.values_at(:payment_status, :stripe_account_origin)
    assert_equal 1, @stripe.created.size
  end

  test "when the account that made it is gone, the organizer is told and only they can let the golfer pay again" do
    use_client_account
    team = team_entry
    @stripe.use do
      pay(team)
      @config.update!(payment_mode: "platform_collect", encrypted_public_key: nil, encrypted_secret_key: nil, encrypted_webhook_secret: nil)
      pay(team)
      assert_equal "payment_checking", body["code"]

      row = listed.sole
      assert_equal ["unreadable", team.id], row.values_at("state", "registration_id")
      assert_match(/no longer connected/, row["problem"])

      release(team, account_checked: false)
      assert_response :unprocessable_entity

      # Someone can still pay on that page, so a new one would make two.
      release(team)
      assert_equal "still_payable", body["result"]
      assert_match(/until/, body["message"])
      assert_equal [row], body["payments"]
      pay(team)
      assert_response :conflict

      travel 25.hours
      release(team)
      assert_response :success
      assert_equal "closed", body["result"]
      assert_empty body["payments"]

      pay(team)
      assert_response :success
      assert_equal PLATFORM_KEY, @stripe.created.last.account
    end
    released = attempts(team).find_by!(closed_reason: "released")
    assert_equal [users(:super_admin).id, users(:super_admin).name], released.values_at(:closed_by_id, :closed_by_name)
    assert released.closed_at
    assert_equal 1, ActivityLog.where(action: "payment_reopened", tournament: @tournament).count
  end

  test "while Stripe can be read, its answer decides and the organizer can't override it" do
    team = team_entry
    @stripe.use do
      pay(team)
      release(team)
      assert_equal "open", body["result"]
      assert_equal 1, attempts(team).open.count

      @stripe.pay(attempts(team).open.sole.checkout_session_id)
      release(team)
      assert_equal "paid", body["result"]
    end
    assert_equal "paid", team.reload.payment_status
  end

  test "a checkout from before accounts were kept isn't reused when it is on another account" do
    team = team_entry
    team.update_columns(stripe_checkout_session_id: "cs_platform")
    @stripe.add("cs_platform", account: PLATFORM_KEY)
    use_client_account
    @stripe.use do
      pay(team)
      assert_response :success
    end
    assert_equal CLIENT_KEY, @stripe.payable.sole.account
  end

  # --- Edits and cancellations -------------------------------------------------

  # Every admin screen that can change a price, take an entry out of the field or remove it.
  ENDINGS = {
    "a team's price" => [:team, ->(t, e) { t.edit_team(e, payment_amount_cents: 7_000) }],
    "cancelling a team" => [:team, ->(t, e) { t.edit_team(e, registration_status: "cancelled") }],
    "cancelling a team on the event page" => [:team, ->(t, e) { t.admin_post "/api/v1/registrations/#{e.id}/cancel", seen_updated_at: t.seen(e) }],
    "moving a team to the waitlist" => [:team, ->(t, e) { t.edit_team(e, registration_status: "waitlist") }],
    "cancelling a golfer" => [:golfer, ->(t, e) { t.admin_post "/api/v1/golfers/#{e.id}/cancel" }],
    "cancelling on the event page" => [:golfer, ->(t, e) { t.admin_post "#{t.event_golfer_path(e)}/cancel", seen_updated_at: t.seen(e) }],
    "editing a golfer to cancelled" => [:golfer, ->(t, e) { t.admin_patch "/api/v1/golfers/#{e.id}", golfer: { registration_status: "cancelled" } }],
    "editing on the event page" => [:golfer, ->(t, e) { t.admin_patch t.event_golfer_path(e), golfer: { registration_status: "cancelled" } }],
    "moving a golfer to the waitlist" => [:golfer, ->(t, e) { t.admin_post "/api/v1/golfers/#{e.id}/demote" }],
    "deleting a golfer" => [:golfer, ->(t, e) { t.delete "/api/v1/golfers/#{e.id}", headers: t.auth_headers }]
  }.freeze

  test "every way to change or end an entry closes its checkout first" do
    ENDINGS.each do |name, (kind, act)|
      record = kind == :team ? team_entry : golfer_entry
      @stripe.use do
        pay(record)
        act.call(self, record)
        assert_includes 200..299, response.status, "#{name}: #{response.body}"
      end
      assert_empty @stripe.payable, name
      assert_equal 0, PaymentAttempt.open.where(tournament: @tournament).count, name
    end
  end

  test "when the checkout can't be closed the change is refused with the reason, and nothing is half done" do
    ENDINGS.each do |name, (kind, act)|
      record = kind == :team ? team_entry : golfer_entry
      record.update_columns(group_id: @tournament.groups.create!(group_number: @tournament.groups.count + 1).id, position: 1) if record.is_a?(Golfer)
      @stripe.fail.clear
      @stripe.use do
        pay(record)
        before = record.reload.attributes
        @stripe.fail[:expire] = Stripe::APIConnectionError.new("no answer")
        act.call(self, record)
        assert_response :conflict, name
        assert_equal "payment_open", body["code"], name
        assert_match(/nothing was changed.*Payments to check/, body["error"], name)
        assert_equal before, record.reload.attributes, name
      end
      assert_equal "unreadable", listed.last["state"]
    end
  end

  test "a refund by hand is only for a payment on record, and leaves an unpaid entry's checkout alone" do
    golfer = golfer_entry
    @stripe.use do
      pay(golfer)
      admin_post "/api/v1/golfers/#{golfer.id}/mark_refunded", seen_updated_at: seen(golfer)
      assert_response :unprocessable_entity
      assert_equal 1, @stripe.payable.size

      admin_post "/api/v1/golfers/#{golfer.id}/verify_payment", payment_method: "cash"
      assert_empty @stripe.payable
      admin_post "/api/v1/golfers/#{golfer.id}/mark_refunded", seen_updated_at: seen(golfer)
      assert_response :success
    end
    assert_equal %w[refunded cancelled], golfer.reload.values_at(:payment_status, :registration_status)
  end

  test "an edit that finds the entry just paid saves the payment and changes nothing else" do
    team = team_entry
    @stripe.use do
      pay(team)
      @stripe.pay(body["session_id"])
      edit_team(team, registration_status: "cancelled")
    end
    assert_response :conflict
    assert_equal "just_paid_online", body["code"]
    assert_equal ["paid", "confirmed"], team.reload.values_at(:payment_status, :registration_status)
  end

  test "an edit that changes neither the price nor the place leaves the checkout alone" do
    team = team_entry
    @stripe.use do
      pay(team)
      edit_team(team, team_name: "New Name", payment_amount_cents: 10_000, registration_status: "confirmed")
      assert_response :success
    end
    assert_equal 1, @stripe.payable.size
  end

  test "a price change made while an unanswered checkout is waiting closes that one too" do
    team = team_entry
    @stripe.fail[:lose_answer] = true
    @stripe.use do
      pay(team)
      edit_team(team, payment_amount_cents: 7_000)
      assert_response :success
    end
    assert_empty @stripe.payable
    assert_equal 1, @stripe.created.size
  end

  test "cash at the desk closes the checkout, and is saved and listed when that fails" do
    golfer = golfer_entry
    @stripe.use do
      pay(golfer)
      admin_post "/api/v1/golfers/#{golfer.id}/verify_payment", payment_method: "cash"
      assert_response :success
      assert_empty @stripe.payable

      other = golfer_entry
      pay(other)
      @stripe.fail[:expire] = Stripe::APIConnectionError.new("no answer")
      admin_post "/api/v1/golfers/#{other.id}/verify_payment", payment_method: "cash"
      assert_response :success
      assert_equal ["paid", "cash"], other.reload.values_at(:payment_status, :payment_method)
      assert_equal ["still_open", other.id], listed.sole.values_at("state", "golfer_id")

      # It is paid after all. The second payment is kept and shown, and the cash stays as it was.
      @stripe.fail.clear
      webhook(@stripe.pay(attempts(other).open.sole.checkout_session_id))
      assert_equal ["paid", "cash", nil], other.reload.values_at(:payment_status, :payment_method, :stripe_payment_intent_id)
      assert_equal ["review", "second_payment", 10_000], listed.sole.values_at("state", "review_reason", "paid_cents")
    end
  end

  test "marking a team paid and cancelled at once is refused while its checkout can't be closed" do
    team = team_entry
    @stripe.use do
      pay(team)
      @stripe.fail[:expire] = Stripe::APIConnectionError.new("no answer")
      edit_team(team, payment_status: "paid", registration_status: "cancelled")
      assert_response :conflict
    end
    assert_equal %w[unpaid confirmed], team.reload.values_at(:payment_status, :registration_status)
  end

  test "cash is not saved on top of a card payment that just went in" do
    golfer = golfer_entry
    @stripe.use do
      pay(golfer)
      @stripe.pay(body["session_id"])
      admin_post "/api/v1/golfers/#{golfer.id}/verify_payment", payment_method: "cash"
    end
    assert_response :conflict
    assert_equal ["paid", "stripe"], golfer.reload.values_at(:payment_status, :payment_method)
  end

  # --- Payments ----------------------------------------------------------------

  test "a payment never overwrites the agreed price, and a refund gives back what was charged" do
    golfer = golfer_entry
    @stripe.use do
      pay(golfer)
      paid = @stripe.pay(body["session_id"])
      golfer.update_columns(payment_amount_cents: 8_000)
      confirm(paid)
    end
    assert_equal ["paid", 8_000], golfer.reload.values_at(:payment_status, :agreed_amount_cents)
    assert_equal [10_000] * 3, [golfer.payment_amount_cents, golfer.booked_amount_cents, golfer.charged_cents], "what came in is what every report counts"
    assert_equal ["amount_differs", 8_000, 10_000], listed.sole.values_at("review_reason", "agreed_cents", "paid_cents")

    post "/api/v1/tournaments/#{@tournament.id}/payment_attempts/#{listed.sole['id']}/reviewed", headers: auth_headers
    assert_response :success
    assert_empty body["payments"]
  end

  test "an entry set back to unpaid owes its agreed price again, not the amount that was typed" do
    doors = {
      "payment status" => [golfer_entry(cents: 16_000), ->(entry) { admin_post("/api/v1/golfers/#{entry.id}/update_payment_status", payment_status: "unpaid", seen_updated_at: seen(entry)) }],
      "golfer edit" => [golfer_entry(cents: 16_000), ->(entry) { admin_patch("/api/v1/golfers/#{entry.id}", golfer: { payment_status: "unpaid" }, seen_updated_at: seen(entry)) }],
      "event admin edit" => [golfer_entry(cents: 16_000), ->(entry) { admin_patch(event_golfer_path(entry), golfer: { payment_status: "unpaid" }, seen_updated_at: seen(entry)) }],
      "team edit" => [team_entry(cents: 16_000), ->(entry) { edit_team(entry, payment_status: "unpaid") }]
    }
    doors.each do |door, (entry, undo)|
      # A new fee must not change what this entry agreed to.
      @tournament.update!(entry_fee: 20_000)
      if entry.is_a?(Golfer)
        admin_patch("/api/v1/golfers/#{entry.id}/mark_paid", payment_method: "cash", payment_amount_cents: 1_000, amount_typed: true)
      else
        edit_team(entry, payment_status: "paid", payment_amount_cents: 1_000)
      end
      assert_equal ["paid", 1_000], entry.reload.values_at(:payment_status, :payment_amount_cents), door

      undo.call(entry)
      assert_response :success, door
      assert_equal ["unpaid", 1_000, 16_000, 16_000], [*entry.reload.values_at(:payment_status, :payment_amount_cents, :agreed_amount_cents), entry.amount_due_cents], door
      @stripe.use { pay(entry) }
      assert_equal 16_000, @stripe.created.last.amount_total, door
    end
  end

  test "a second payment is kept and flagged, and refunding it leaves the first one alone" do
    golfer = golfer_entry
    @stripe.use do
      pay(golfer)
      first = @stripe.pay(body["session_id"])
      webhook(first)
      webhook(first)
      assert_empty listed, "the same notice twice is one payment"

      second = @stripe.add("cs_second", account: PLATFORM_KEY, metadata: { organization_id: @org.id, golfer_id: golfer.id.to_s, item_type: "registration" })
      webhook(@stripe.pay(second.id))
      confirm(second)
      assert body["success"]
      assert_match(/already paid/, body["message"])

      row = listed.sole
      assert_equal ["second_payment", "pi_cs_second"], row.values_at("review_reason", "payment_reference")
      assert_equal "pi_#{first.id}", golfer.reload.stripe_payment_intent_id

      notice("charge.refunded", id: "ch_2", payment_intent: "pi_cs_second", amount: 10_000, amount_refunded: 10_000, metadata: second.metadata, refunds: { data: [] })
      assert_equal ["paid", "confirmed"], golfer.reload.values_at(:payment_status, :registration_status)
      assert_empty listed

      # The bank sent that refund back, so the second payment is still theirs to return. Told twice, listed once.
      2.times { notice("refund.failed", id: "re_2", payment_intent: "pi_cs_second", amount: 10_000, status: "failed", metadata: second.metadata) }
      assert_equal "second_payment", listed.sole["review_reason"]
      assert_equal ["paid", 0], [golfer.reload.payment_status, golfer.refund_amount_cents.to_i]

      # The notice from before it failed arrives late. The money is still with the organizer.
      notice("charge.refunded", id: "ch_2", payment_intent: "pi_cs_second", amount: 10_000, amount_refunded: 10_000, metadata: second.metadata, refunds: { data: [] })
      assert_equal "second_payment", listed.sole["review_reason"]

      # Once the organizer has dealt with it, only another failed refund brings it back.
      PaymentAttempt.find_by!(payment_intent_id: "pi_cs_second").update!(reviewed_at: Time.current)
      notice("refund.failed", id: "re_2", payment_intent: "pi_cs_second", amount: 10_000, status: "failed", metadata: second.metadata)
      assert_empty listed
      notice("refund.failed", id: "re_3", payment_intent: "pi_cs_second", amount: 10_000, status: "failed", metadata: second.metadata)
      assert_equal "second_payment", listed.sole["review_reason"]
    end
  end

  test "a payment that arrives after a cancellation or a deletion is kept and flagged" do
    cancelled, deleted = golfer_entry, golfer_entry
    @stripe.use do
      [cancelled, deleted].each { |golfer| pay(golfer) }
      cancelled.update_columns(registration_status: "cancelled")
      Golfer.where(id: deleted.id).delete_all
      @stripe.payable.each { |checkout| webhook(@stripe.pay(checkout.id)) }
    end
    assert_equal ["cancelled", "paid"], cancelled.reload.values_at(:registration_status, :payment_status)
    assert_equal %w[entry_removed paid_after_cancel], listed.pluck("review_reason").sort
  end

  test "a payment page Stripe can't tell us about is never replaced while someone can still pay on it" do
    team, older = team_entry, team_entry
    older.update_columns(stripe_checkout_session_id: "cs_older")
    @stripe.add("cs_older", account: PLATFORM_KEY)
    @stripe.use do
      pay(team)
      @stripe.fail[:retrieve] = Stripe::APIConnectionError.new("no answer")
      [team, older].each do |entry|
        check(entry)
        release(entry)
        assert_equal "still_payable", body["result"]
        assert_equal 1, attempts(entry).open.count
      end
      travel 25.hours
      [team, older].each do |entry|
        release(entry)
        assert_equal "closed", body["result"]
      end
      @stripe.fail.clear

      # Stripe kept the payment to itself until now. It is saved all the same.
      pay(team)
      webhook(@stripe.pay(attempts(team).order(:id).first.checkout_session_id))
    end
    assert_equal "paid", team.reload.payment_status
    assert_equal %w[closed paid], attempts(team).pluck(:status).sort
  end

  test "letting someone pay again closes the attempt the organizer looked for, and no later one" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    recorded, before_the_deploy = golfer_entry, golfer_entry
    pay_outside(recorded)
    before_the_deploy.update_columns(payment_status: "pending", payment_type: "swipe_simple")

    [recorded, before_the_deploy].each do |golfer|
      # Two organizers have this row on their screen.
      row = listed.find { |line| line["golfer_id"] == golfer.id }
      release(golfer, attempt_id: row["id"])
      assert_equal "closed", body["result"]
      pay_outside(golfer)
      assert_response :success

      release(golfer, attempt_id: row["id"])
      assert_equal "changed", body["result"]
      assert_match(/gone to pay again/, body["message"])
      assert_equal 1, attempts(golfer).open.count
      assert_equal "pending", golfer.reload.payment_status
      assert_includes body["payments"].pluck("id"), attempts(golfer).open.sole.id

      release(golfer, attempt_id: attempts(golfer).open.sole.id)
      assert_equal "closed", body["result"]
      # Pressed twice, with nothing sent out since.
      release(golfer, attempt_id: row["id"])
      assert_equal "closed", body["result"]
    end
  end

  # --- Checkouts from before attempts were kept --------------------------------

  test "Stripe reports a payment for a checkout made before the deploy and never touched since" do
    team, golfer = team_entry, golfer_entry
    [[team, "cs_before_team", { registration_id: team.id.to_s }], [golfer, "cs_before_golfer", { golfer_id: golfer.id.to_s }]].each do |record, id, who|
      record.update_columns(stripe_checkout_session_id: id)
      @stripe.add(id, account: PLATFORM_KEY, metadata: { organization_id: @org.id, item_type: "registration", **who })
      # The organization stopped taking cards since. The money is in all the same.
      @config.update!(payment_mode: "offline", processor_provider: "none")
      @stripe.use { webhook(@stripe.pay(id)) }
      assert_equal ["paid", "pi_#{id}", "platform_live"], record.reload.values_at(:payment_status, :stripe_payment_intent_id, :stripe_account_origin), id
      assert_equal ["paid", 10_000], attempts(record).sole.values_at(:status, :paid_amount_cents)
    end
  end

  test "an earlier checkout that was replaced before the deploy is recorded, and the newer one is closed" do
    team = team_entry
    @stripe.add("cs_first", account: PLATFORM_KEY, metadata: { organization_id: @org.id, item_type: "registration", registration_id: team.id.to_s })
    @stripe.add("cs_newer", account: PLATFORM_KEY)
    team.update_columns(stripe_checkout_session_id: "cs_newer")
    @stripe.use { webhook(@stripe.pay("cs_first")) }
    assert_equal ["paid", "pi_cs_first"], team.reload.values_at(:payment_status, :stripe_payment_intent_id)
    assert_empty @stripe.payable
  end

  test "a payment on the old embedded page still makes its golfer" do
    @stripe.add("cs_embedded", account: PLATFORM_KEY, metadata: {
      organization_id: @org.id, tournament_id: @tournament.id.to_s, item_type: "registration", golfer_name: "Sample Embedded",
      golfer_email: "embedded@example.test", golfer_phone: "+16715550188", payment_type: "stripe"
    })
    @stripe.use do
      paid = @stripe.pay("cs_embedded")
      webhook(paid)
      webhook(paid)
    end
    golfer = @tournament.golfers.find_by!(email: "embedded@example.test")
    assert_equal ["paid", "confirmed", 10_000], golfer.values_at(:payment_status, :registration_status, :payment_amount_cents)
  end

  test "an open checkout from before the deploy is taken in the first time its entry is touched" do
    team = team_entry
    @stripe.add("cs_before", account: PLATFORM_KEY)
    team.update_columns(stripe_checkout_session_id: "cs_before")
    @stripe.use do
      pay(team)
      assert_equal "cs_before", body["session_id"]
      edit_team(team, payment_amount_cents: 5_000)
      assert_response :success
    end
    assert_empty @stripe.payable
  end

  # A rollback and a second deploy: in between, the older code recorded a payment without knowing about attempts.
  test "a payment the older code saved while its attempt was open is recognized, not counted twice" do
    team = team_entry
    @stripe.use do
      pay(team)
      paid = @stripe.pay(body["session_id"])
      team.update_columns(payment_status: "paid", payment_method: "stripe", stripe_payment_intent_id: paid.payment_intent, paid_at: Time.current)
      assert_equal ["still_open"], listed.pluck("state")

      check(team)
      assert_response :success
      assert_empty body["payments"]
      webhook(paid)
    end
    assert_equal [["paid", nil]], attempts(team).pluck(:status, :review_reason)
    assert_empty listed
  end

  test "checking a paid entry closes the page that was left open" do
    team = team_entry
    @stripe.use do
      pay(team)
      team.update_columns(payment_status: "paid", payment_method: "cash", paid_at: Time.current)
      check(team)
      assert_match(/closed/, body["message"])
      assert_empty body["payments"]
      assert_empty @stripe.payable
    end
  end

  test "a payment Stripe is still deciding on is listed as that" do
    team = team_entry
    @stripe.use do
      pay(team)
      @stripe.checkouts[body["session_id"]].status = "complete"
      pay(team)
      assert_equal "processing", listed.sole["state"]
    end
  end

  test "a notice for another organization's entry, or from another account, is ignored" do
    team = team_entry
    @stripe.use do
      pay(team)
      paid = @stripe.pay(body["session_id"])
      attempts(team).sole.update!(account_origin: "client_processor:#{@org.id}")
      webhook(paid)
      assert_equal "unpaid", team.reload.payment_status

      attempts(team).sole.update!(account_origin: "platform_live")
      webhook(paid.dup.tap { |copy| copy.metadata = copy.metadata.merge(organization_id: SecureRandom.uuid) })
      assert_equal "unpaid", team.reload.payment_status

      webhook(paid)
      assert_equal "paid", team.reload.payment_status
    end
  end

  # --- Pages opened before this release ------------------------------------------
  # Each request is word for word what the older published pages send. The server goes live first, so they meet it.

  test "a team's payment from the old check-in window is refused, because that window never showed the method it sends" do
    team = team_entry
    before = team.reload.attributes
    admin_post "/api/v1/registrations/#{team.id}/verify_payment", payment_method: "swipe_simple_confirmed", notes: "", shown_amount_cents: 10_000
    assert_response :conflict
    assert_equal "page_outdated", body["code"]
    assert_match(/nothing was saved\. Reload/, body["error"])
    assert_equal before, team.reload.attributes
  end

  test "the old walk-in window, which can't send the category, adds nobody and says to refresh" do
    assert_no_difference -> { Golfer.count } do
      admin_post "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@tournament.slug}/golfers",
                 golfer: { name: "Sample Walk-in", email: "walkin@example.test", phone: "+16715550100", payment_type: "walk_in", payment_status: "paid", payment_method: "cash" },
                 waiver_accepted: true, payment_amount_cents: 10_000, amount_typed: true, payment_notes: "Walk-in registration - cash"
    end
    assert_response :conflict
    assert_equal "page_outdated", body["code"]
    assert_match(/nothing was saved\. Reload/, body["error"])
  end

  test "a comp from the old Payments window is saved as no money, whatever amount it sends" do
    [{ shown_amount_cents: 10_000 }, { payment_amount_cents: 10_000, amount_typed: true }].each do |amount|
      golfer = golfer_entry
      admin_patch "/api/v1/golfers/#{golfer.id}/mark_paid", payment_method: "comp", payment_notes: "", receipt_number: "", **amount
      assert_response :success
      assert_equal ["paid", "comp", 0, 0], golfer.reload.then { |g| [g.payment_status, g.payment_method, g.payment_amount_cents, g.booked_amount_cents] }
      assert_equal 10_000, golfer.agreed_amount_cents
    end
  end

  test "the old Add window's two requests record one payment" do
    admin_post "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@tournament.slug}/golfers",
               golfer: { name: "Sample Player", email: "added@example.test", phone: "+16715550101", team_category: "Co-Ed", tournament_id: @tournament.id,
                         registration_status: "confirmed", registration_source: "admin", payment_type: "pay_on_day", payment_status: "paid",
                         payment_method: "cash", is_team_captain: true, waiver_accepted_at: Time.current.iso8601 },
               payment_notes: "Marked paid on registration (cash)"
    assert_response :created
    golfer = Golfer.find(body.dig("golfer", "id"))
    before = golfer.attributes
    admin_patch "/api/v1/golfers/#{golfer.id}/mark_paid", payment_method: "cash", payment_notes: "Marked paid on registration (cash)"
    assert_response :success
    assert body["already_paid"]
    assert_equal before, golfer.reload.attributes
    assert_equal ["paid", "cash", 10_000], [golfer.payment_status, golfer.payment_method, golfer.payment_amount_cents]
  end

  test "the old edit window can undo a payment it shows, and can't turn it into a comp" do
    golfer = golfer_entry
    admin_patch "/api/v1/golfers/#{golfer.id}/mark_paid", payment_method: "cash", payment_amount_cents: 1_000, amount_typed: true
    before = golfer.reload.attributes
    admin_patch event_golfer_path(golfer), golfer: { payment_method: "comp" }, seen_updated_at: seen(golfer)
    assert_response :unprocessable_entity
    assert_match(/unpaid first/i, body["error"])
    assert_equal before, golfer.reload.attributes
    admin_patch event_golfer_path(golfer), golfer: { payment_status: "unpaid", payment_method: "" }, seen_updated_at: seen(golfer)
    assert_response :success
    assert_equal ["unpaid", 10_000], [golfer.reload.payment_status, golfer.amount_due_cents]
  end

  test "an old page that is sent to Payments to check is told to refresh if it has no such list" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    golfer = golfer_entry
    pay_outside(golfer)
    assert_response :success
    admin_post "#{event_golfer_path(golfer)}/cancel"
    assert_response :conflict
    assert_match(/Payments to check.*refresh/i, body["error"])
    assert_not golfer.reload.cancelled?
  end

  test "the old embedded address refuses, saves nothing and says what to do" do
    assert_no_difference ["Golfer.count", "PaymentAttempt.count"] do
      @stripe.use do
        post "/api/v1/checkout/embedded", params: { golfer: { name: "A", email: "a@example.test", phone: "1" } }, headers: { "Host" => HOST }, as: :json
      end
    end
    assert_response :gone
    assert_equal "page_outdated", body["code"]
    assert_match(/Refresh it/, body["error"])
    assert_empty @stripe.created
  end

  # --- Nothing to pay ----------------------------------------------------------

  test "a saved total of nothing is settled without Stripe, by the page and by a link" do
    [[team_entry, :pay], [golfer_entry, :pay_by_link]].each do |record, door|
      record.update_columns(payment_amount_cents: 0)
      @tournament.update!(entry_fee: 25_000)
      @stripe.use { send(door, record) }
      assert_response :success
      assert body["settled"]
      assert_equal ["paid", 0], record.reload.values_at(:payment_status, :payment_amount_cents)
    end
    assert_empty @stripe.created
    assert_equal 0, PaymentAttempt.count
  end

  test "an entry with no saved price keeps the one it was first asked to pay" do
    golfer = golfer_entry(cents: nil)
    @stripe.use do
      pay(golfer)
      @tournament.update!(entry_fee: 20_000)
      pay(golfer)
      assert_response :success
    end
    assert_equal [10_000], @stripe.created.map(&:amount_total)
    assert_equal 10_000, golfer.reload.payment_amount_cents
  end

  # --- The organizer's outside payment page ------------------------------------

  test "an outside payment page is offered once, then only the organizer can offer it again" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    @config.update!(payment_mode: "external_link", processor_provider: "swipesimple", external_checkout_url: "https://pay.example.test/org")
    team = team_entry
    pay_outside(team)
    assert_equal "https://pay.example.test/event", body["redirect_url"]

    [-> { pay_outside(team) }, -> { pay_by_link(team) }].each do |again|
      again.call
      assert_response :conflict
      assert_equal "payment_checking", body["code"]
    end
    assert_equal ["outside", team.id, 10_000], listed.sole.values_at("state", "registration_id", "amount_cents")

    edit_team(team, payment_amount_cents: 7_000)
    assert_response :conflict
    assert_match(/outside payment page.*Not paid\. Let them pay again/, body["error"])

    check(team)
    assert_equal "checking", body["result"]
    release(team)
    assert_equal "closed", body["result"]
    assert_equal "unpaid", team.reload.payment_status
    edit_team(team, payment_amount_cents: 7_000)
    assert_response :success
    pay_by_link(team)
    assert_response :success
    assert_equal 7_000, attempts(team).open.sole.amount_cents

    # Found in the account this time.
    admin_post "/api/v1/registrations/#{team.id}/verify_payment", payment_method: "swipe_simple_confirmed"
    assert_response :success
    assert_equal ["paid", users(:super_admin).id], attempts(team).order(:id).last.values_at(:status, :closed_by_id)
    assert_empty listed
  end

  test "someone sent to the outside page before the deploy is listed and stays blocked" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    golfer = golfer_entry
    golfer.update_columns(payment_status: "pending", payment_type: "swipe_simple")
    assert_equal ["outside", golfer.id, nil], listed.sole.values_at("state", "golfer_id", "id")
    pay_outside(golfer)
    assert_response :conflict
    release(golfer)
    pay_outside(golfer)
    assert_response :success
  end

  test "an open card checkout is closed before anyone is sent to the outside page" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    team = team_entry
    @stripe.use do
      pay(team)
      pay_outside(team)
      assert_response :success
    end
    assert_empty @stripe.payable
  end

  # --- Emailed links -----------------------------------------------------------

  test "a payment link works for a golfer and for a team, and says what it is before anyone pays" do
    [golfer_entry, team_entry].each do |record|
      get "/api/v1/payment_links/#{record.payment_token}", headers: { "Host" => HOST }
      assert_response :success
      assert_equal ["unpaid", "card", 10_000], body.values_at("state", "pay_with", "entry_fee_cents")
      assert_no_match(/@example\.test|\+1671/, response.body)

      @stripe.use { pay_by_link(record, expected_amount_cents: 9_000) }
      assert_response :conflict
      assert_equal "total_changed", body["code"]
      @stripe.use { pay_by_link(record, expected_amount_cents: 10_000) }
      assert_response :success
      assert_match %r{/pay/#{record.payment_token}\z}, @stripe.created.last.params[:cancel_url]
    end
  end

  test "an emailed link opens our own page, also when the organizer takes payment elsewhere" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    assert_match %r{/pay/}, golfer_entry.payment_link_url
  end

  # --- Who may do this ---------------------------------------------------------

  test "a link sends a walk-in to the walk-in payment page, and nobody else" do
    @config.update!(payment_mode: "external_link", processor_provider: "swipesimple", external_walkin_url: "https://pay.example.test/walk-in")
    walk_in, ordinary = golfer_entry, golfer_entry
    walk_in.update_columns(payment_type: "walk_in")
    ways = [walk_in, ordinary].map do |golfer|
      get "/api/v1/payment_links/#{golfer.payment_token}", headers: { "Host" => HOST }
      body["pay_with"]
    end
    assert_equal %w[outside_page organizer], ways
    pay_by_link(walk_in)
    assert_equal "https://pay.example.test/walk-in", body["checkout_url"] || body["redirect_url"]
  end

  test "only people who manage this event's money see or release its payments" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    team = team_entry
    pay_outside(team)
    helper = User.create!(email: "helper-#{SecureRandom.hex(3)}@example.test", name: "Sample Helper", role: "tournament_admin", clerk_id: "clerk_#{SecureRandom.hex(4)}")
    @org.add_member(helper, role: "volunteer")
    other = Organization.create!(name: "Other Club", slug: "other-#{SecureRandom.hex(4)}")
    stranger = User.create!(email: "stranger-#{SecureRandom.hex(3)}@example.test", name: "Sample Stranger", role: "org_admin", clerk_id: "clerk_#{SecureRandom.hex(4)}")
    other.add_admin(stranger)

    [helper, stranger].each do |person|
      authenticate_as(person)
      get attempts_path, headers: auth_headers
      assert_includes [403, 404], response.status
      %w[check release].each do |action|
        admin_post "#{attempts_path}/#{action}", registration_id: team.id, account_checked: true
        assert_includes [403, 404], response.status
      end
      admin_post "#{attempts_path}/#{attempts(team).sole.id}/reviewed"
      assert_includes [403, 404], response.status
    end
    get attempts_path
    assert_response :unauthorized
    assert_equal 1, attempts(team).open.count

    # Another event's entry can't be reached through this event.
    elsewhere = other.tournaments.create!(name: "Other Event", slug: "other-event", year: 2027, status: "open", entry_fee: 1_000)
    admin_post "/api/v1/tournaments/#{elsewhere.id}/payment_attempts/release", registration_id: team.id, account_checked: true
    assert_response :not_found
    assert_equal 1, attempts(team).open.count
  end

  # --- Helpers the table of admin screens uses ---------------------------------

  def admin_post(path, **params) = post(path, params: params, headers: auth_headers, as: :json)
  def admin_patch(path, **params) = patch(path, params: params, headers: auth_headers, as: :json)
  def edit_team(team, **changes) = admin_patch("/api/v1/registrations/#{team.id}", registration: changes, seen_updated_at: seen(team))

  # The version of the entry on the page someone is looking at.
  def seen(entry) = entry.class.find(entry.id).updated_at
  def event_golfer_path(golfer) = "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@tournament.slug}/golfers/#{golfer.id}"

  private

  def body = JSON.parse(response.body)
  def attempts_path = "/api/v1/tournaments/#{@tournament.id}/payment_attempts"
  def attempts(record) = PaymentAttempt.where((record.is_a?(Golfer) ? :golfer_id : :registration_id) => record.id)

  def listed
    get attempts_path, headers: auth_headers
    assert_response :success
    body["payments"]
  end

  def ref(record) = { (record.is_a?(Golfer) ? :golfer_id : :registration_id) => record.id }
  def check(record) = admin_post("#{attempts_path}/check", **ref(record))
  # The page sends the attempt it shows. One from before attempts were kept has no id.
  def release(record, account_checked: true, attempt_id: attempts(record).open.pick(:id))
    admin_post("#{attempts_path}/release", account_checked: account_checked, attempt_id: attempt_id, **ref(record))
  end

  def golfer_entry(cents: 10_000)
    golfer = @tournament.golfers.create!(
      name: "Sample Golfer", email: "golfer-#{SecureRandom.hex(4)}@example.test", phone: "+16715550142", team_category: "Male", payment_type: "stripe",
      registration_status: "confirmed", waiver_accepted_at: Time.current, payment_amount_cents: cents
    )
    golfer.tap(&:generate_payment_token!)
  end

  def team_entry(golfer: nil, cents: 10_000)
    team = @tournament.registrations.create!(
      organization: @org, golfer: golfer, registration_source: "public", registration_status: "confirmed", payment_type: "stripe", payment_status: "unpaid",
      payment_amount_cents: cents, team_members_attributes: [{ name: "Sample Player", email: "team-#{SecureRandom.hex(4)}@example.test", phone: "+16715550143" }]
    )
    team.tap(&:generate_payment_token!)
  end

  # The golfer was imported at $100. The organizer edited the linked team to $80.
  def imported_entry
    golfer = golfer_entry
    [golfer, team_entry(golfer: golfer, cents: 8_000)]
  end

  def use_client_account
    @config.update!(payment_mode: "client_processor", processor_provider: "stripe", encrypted_public_key: "pk_live_client", encrypted_secret_key: CLIENT_KEY, encrypted_webhook_secret: "whsec_client")
  end

  def pay(record, token: record.payment_token, **extra)
    post "/api/v1/checkout", params: { payment_token: token, **extra }, headers: { "Host" => HOST }, as: :json
  end

  def pay_outside(record)
    post "/api/v1/checkout/swipe_simple", params: { payment_token: record.payment_token }, headers: { "Host" => HOST }, as: :json
  end

  def pay_by_link(record, **extra)
    post "/api/v1/payment_links/#{record.payment_token}/checkout", params: extra, headers: { "Host" => HOST }, as: :json
  end

  # Someone comes back from the payment page.
  def confirm(checkout)
    @stripe.pay(checkout.id) if checkout.status == "open"
    post "/api/v1/checkout/confirm", params: { session_id: checkout.id }, headers: { "Host" => HOST }, as: :json
    assert_response :success, response.body
  end

  def webhook(checkout)
    notice("checkout.session.completed", id: checkout.id, payment_status: checkout.payment_status, payment_intent: checkout.payment_intent,
                                         amount_total: checkout.amount_total, metadata: checkout.metadata)
    assert_response :ok
  end

  def notice(type, **object)
    payload = { id: "evt_#{SecureRandom.hex(4)}", type: type, livemode: true, data: { object: object } }.to_json
    at = Time.current
    signature = Stripe::Webhook::Signature.compute_signature(at, payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    post "/api/v1/webhooks/stripe", params: payload,
         headers: { "HTTP_STRIPE_SIGNATURE" => Stripe::Webhook::Signature.generate_header(at, signature), "CONTENT_TYPE" => "application/json" }
  end
end
