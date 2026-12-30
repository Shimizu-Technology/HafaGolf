# frozen_string_literal: true

require "test_helper"

# What a golfer agreed to on the sign-up page is what gets saved, and what was saved is what gets charged.
class SavedEntryAgreementTest < ActionDispatch::IntegrationTest
  HOST = "saved-entry.localhost"
  OTHER_HOST = "other-club.localhost"
  Session = Struct.new(:id, :url, :status, :payment_status, :amount_total, :payment_intent, :metadata, :client_secret, keyword_init: true)

  setup do
    @org = Organization.create!(name: "Island Golf Club", slug: "saved-entry-#{SecureRandom.hex(4)}")
    @org.organization_domains.create!(hostname: HOST, is_primary: true)
    @config = OrganizationPaymentConfig.create!(
      organization: @org,
      payment_mode: "client_processor",
      processor_provider: "stripe",
      test_mode: false,
      encrypted_public_key: "pk_live_saved_entry",
      encrypted_secret_key: "sk_live_saved_entry",
      encrypted_webhook_secret: "whsec_saved_entry"
    )
    @tournament = Tournament.create!(
      organization: @org,
      name: "Island Classic 2027",
      slug: "island-classic-2027",
      year: 2027,
      status: "open",
      registration_open: true,
      public_listed: true,
      team_size: 2,
      allow_partial_teams: true,
      capacity_unit: "players",
      max_capacity: 4,
      waitlist_enabled: true,
      entry_fee: 15_000,
      early_bird_fee: 10_000,
      early_bird_deadline: 1.day.from_now,
      employee_entry_fee: 5_000,
      config: { "features" => { "employee_pricing" => true } }
    )
    @mulligan = @tournament.tournament_add_ons.create!(
      organization: @org, name: "Mulligan", price_cents: 1_000, max_quantity_per_order: 5, active: true
    )
  end

  # --- Asking for the waitlist, or for a place --------------------------------

  test "asking for the waitlist while the team fits saves nothing and says a spot is open" do
    assert_no_difference ["Registration.count", "TeamMember.count", "GolferAddOn.count"] do
      sign_up(players: 2, entry_for: "waitlist", expected_total_cents: 21_000, add_ons: [{ add_on_id: @mulligan.id, quantity: 1 }])
    end
    assert_response :conflict
    assert_equal "spot_available", body["code"]
    assert_equal({ "entry_fee_cents" => 20_000, "add_ons_total_cents" => 1_000, "total_cents" => 21_000 }, body["quote"])
    assert_equal 4, body.dig("capacity_summary", "public_remaining")
  end

  test "the same answer covers an organization that is paid offline" do
    @config.update!(payment_mode: "offline", processor_provider: "none", encrypted_public_key: nil, encrypted_secret_key: nil, encrypted_webhook_secret: nil)
    assert_no_difference "Registration.count" do
      sign_up(players: 1, entry_for: "waitlist", expected_total_cents: 10_000, payment_type: "pay_on_day")
    end
    assert_response :conflict
    assert_equal "spot_available", body["code"]
  end

  test "asking for a place when only the waitlist has room saves nothing" do
    saved_token(players: 2)
    saved_token(players: 1)
    assert_no_difference "Registration.count" do
      sign_up(players: 2, entry_for: "field", expected_total_cents: 20_000)
    end
    assert_response :conflict
    assert_equal "waitlist_only", body["code"]
    assert_equal 1, body.dig("capacity_summary", "public_remaining")

    # Asked again for the waitlist, the same team is saved there.
    sign_up(players: 2, entry_for: "waitlist", expected_total_cents: 20_000)
    assert_response :created
    assert_equal "waitlist", body.dig("registration", "registration_status")
  end

  test "a page opened before this was asked is told to refresh, and nothing is saved" do
    assert_no_difference "Registration.count" do
      [{}, { entry_for: "field" }, { expected_total_cents: 10_000 }].each do |said|
        sign_up(players: 1, **said)
        assert_response :conflict
        assert_equal "page_outdated", body["code"]
        assert_match(/Refresh it/, body["errors"].first)
      end
    end
  end

  test "an employee number is not used up by an entry that was not saved" do
    number = EmployeeNumber.create!(organization: @org, tournament: @tournament, employee_number: "EMP-1", employee_name: "Sample Staff", used: false)
    sign_up(players: 1, entry_for: "field", expected_total_cents: 10_000, is_employee: true, employee_number: "EMP-1")
    assert_response :conflict
    assert_equal 5_000, body.dig("quote", "total_cents")
    assert_not number.reload.used?

    sign_up(players: 1, entry_for: "field", expected_total_cents: 5_000, is_employee: true, employee_number: "EMP-1")
    assert_response :created
    assert number.reload.used?
  end

  # --- A total that changed while the form was open ----------------------------

  test "a total the golfer has not seen is answered first and never saved" do
    @tournament.update!(early_bird_deadline: 1.minute.ago)
    assert_no_difference "Registration.count" do
      sign_up(players: 1, entry_for: "field", expected_total_cents: 11_000, add_ons: [{ add_on_id: @mulligan.id, quantity: 1 }])
    end
    assert_response :conflict
    assert_equal "total_changed", body["code"]
    assert_equal 16_000, body.dig("quote", "total_cents")

    sign_up(players: 1, entry_for: "field", expected_total_cents: 16_000, add_ons: [{ add_on_id: @mulligan.id, quantity: 1 }])
    assert_response :created
    assert_equal 16_000, body.dig("registration", "payment_amount_cents")
  end

  test "an add-on whose price changed is answered first too, and a total that is no number never passes" do
    @mulligan.update!(price_cents: 1_500)
    sign_up(players: 1, entry_for: "field", expected_total_cents: 11_000, add_ons: [{ add_on_id: @mulligan.id, quantity: 1 }])
    assert_response :conflict
    assert_equal 11_500, body.dig("quote", "total_cents")

    assert_no_difference("Registration.count") { sign_up(players: 1, entry_for: "field", expected_total_cents: "free") }
    assert_response :conflict
  end

  # --- Charging exactly what was saved -----------------------------------------

  test "checkout charges the saved amount after the early rate ends, with and without add-ons" do
    plain = saved_token(players: 2)
    extras = saved_token(players: 1, add_ons: [{ add_on_id: @mulligan.id, quantity: 2 }])
    @tournament.update!(early_bird_deadline: 1.minute.ago, entry_fee: 25_000)
    @mulligan.update!(price_cents: 9_000)

    assert_equal [[20_000, 1]], lines_charged(plain)
    assert_equal [[10_000, 1], [1_000, 2]], lines_charged(extras)
  end

  test "checkout charges the saved employee rate with add-ons" do
    EmployeeNumber.create!(organization: @org, tournament: @tournament, employee_number: "EMP-2", employee_name: "Sample Staff", used: false)
    token = saved_token(players: 2, is_employee: true, employee_number: "EMP-2", add_ons: [{ add_on_id: @mulligan.id, quantity: 1 }])
    @tournament.update!(early_bird_deadline: 1.minute.ago, employee_entry_fee: 8_000)
    assert_equal [[15_000, 1], [1_000, 1]], lines_charged(token)
  end

  test "an amount the organizer set below the add-ons is still charged exactly" do
    token = saved_token(players: 1, add_ons: [{ add_on_id: @mulligan.id, quantity: 5 }])
    Registration.find_by!(payment_token: token).update!(payment_amount_cents: 4_000)
    assert_equal [[4_000, 1]], lines_charged(token)
  end

  test "a golfer record with a saved amount is charged that amount, by checkout and by payment link" do
    golfer = @tournament.golfers.create!(
      name: "Sample Golfer", email: "golfer-#{SecureRandom.hex(3)}@example.test", phone: "+16715550142",
      payment_type: "stripe", payment_status: "unpaid", payment_amount_cents: 16_000, team_category: "Male", waiver_accepted_at: Time.current
    )
    golfer.generate_payment_token!
    GolferAddOn.create!(organization: @org, tournament: @tournament, golfer: golfer, tournament_add_on: @mulligan, quantity: 1, unit_price_cents: 1_000)
    @tournament.update!(entry_fee: 30_000)

    assert_equal [[15_000, 1], [1_000, 1]], lines_charged(golfer.payment_token)
    get "/api/v1/payment_links/#{golfer.payment_token}", headers: { "Host" => HOST }
    assert_equal 16_000, body["entry_fee_cents"]
  end

  # --- What the organizer accepts by hand --------------------------------------

  # Every way to mark a golfer paid by hand: the request, and whether it emails a receipt.
  HAND_PAYMENTS = {
    "verify_payment" => [->(t, g) { t.post "/api/v1/golfers/#{g.id}/verify_payment", params: { payment_method: "cash" }, headers: t.auth_headers, as: :json }, true],
    "payment_details" => [->(t, g) { t.post "/api/v1/golfers/#{g.id}/payment_details", params: { payment_method: "cash" }, headers: t.auth_headers, as: :json }, true],
    "update_payment_status" => [->(t, g) { t.post "/api/v1/golfers/#{g.id}/update_payment_status", params: { payment_status: "paid" }, headers: t.auth_headers, as: :json }, true],
    "mark_paid" => [->(t, g) { t.patch "/api/v1/golfers/#{g.id}/mark_paid", params: { payment_method: "cash" }, headers: t.auth_headers, as: :json }, false],
    "promote_and_checkin" => [->(t, g) { t.post "/api/v1/golfers/#{g.id}/promote_and_checkin", params: { payment_method: "cash" }, headers: t.auth_headers, as: :json }, false],
    "golfer edit" => [->(t, g) { t.patch "/api/v1/golfers/#{g.id}", params: { golfer: { payment_status: "paid", payment_method: "cash" }, seen_updated_at: Golfer.find(g.id).updated_at }, headers: t.auth_headers, as: :json }, false],
    "event admin edit" => [->(t, g) { t.patch t.admin_golfer_path(g), params: { golfer: { payment_status: "paid", payment_method: "cash" }, seen_updated_at: Golfer.find(g.id).updated_at }, headers: t.auth_headers, as: :json }, false]
  }.freeze

  test "a payment marked by hand saves the agreed total, and a later price edit changes neither it nor its receipt" do
    authenticate_as(users(:super_admin))
    {
      "imported at $100, edited to $80" => [->(name) { imported_golfer(name, saved: 10_000, edited: 8_000) }, 8_000],
      "imported with no saved amount" => [->(name) { imported_golfer(name, saved: nil, edited: 10_000) }, 10_000],
      "not imported, extras in the saved amount" => [->(name) { golfer_owing(name, 11_000) }, 11_000],
      "not imported, no saved amount" => [->(name) { golfer_owing(name, nil).tap { |g| add_mulligan(g) } }, 16_000],
      "not imported, saved at nothing" => [->(name) { golfer_owing(name, 0) }, 0]
    }.each do |kind, (build, agreed)|
      HAND_PAYMENTS.each do |way, (request, emails)|
        case_name = "#{kind}, #{way}"
        golfer = build.call(case_name.parameterize)
        assert_equal agreed, golfer.amount_due_cents, case_name

        clear_enqueued_jobs
        request.call(self, golfer)
        assert_response :success, case_name
        assert_equal ["paid", agreed], golfer.reload.values_at(:payment_status, :payment_amount_cents), case_name

        # The receipt is still in the queue when the organizer changes the price.
        golfer.registration&.update_columns(payment_amount_cents: 7_000)
        golfer.update_columns(payment_amount_cents: 7_000)
        @tournament.update!(entry_fee: 40_000)
        next unless emails

        ActionMailer::Base.deliveries.clear
        perform_enqueued_jobs
        receipt = ActionMailer::Base.deliveries.find { |mail| mail.subject.include?("Payment Confirmed") }.body.encoded
        assert_match format("$%.2f", agreed / 100.0), receipt, case_name
        assert_no_match "$70.00", receipt, case_name
      ensure
        @tournament.update!(entry_fee: 15_000)
      end
    end
  end

  test "marking a paid entry paid again keeps what was accepted, and an amount the organizer types is the one saved" do
    authenticate_as(users(:super_admin))
    golfer = imported_golfer("again", saved: 10_000, edited: 8_000)
    patch "/api/v1/golfers/#{golfer.id}/mark_paid", params: { payment_method: "check", payment_amount_cents: 7_500, amount_typed: true }, headers: auth_headers, as: :json
    assert_equal 7_500, golfer.reload.payment_amount_cents

    HAND_PAYMENTS.except("promote_and_checkin").each do |way, (request, _emails)|
      request.call(self, golfer)
      assert_response :success
      assert_equal 7_500, golfer.reload.payment_amount_cents, way
    end
  end

  test "a team registration marked paid saves what it owed, by either door" do
    authenticate_as(users(:super_admin))
    %w[verify edit].each do |door|
      registration = Registration.find_by!(payment_token: saved_token(players: 1))
      registration.update_columns(payment_amount_cents: nil)
      if door == "verify"
        post "/api/v1/registrations/#{registration.id}/verify_payment", params: { payment_method: "cash" }, headers: auth_headers, as: :json
      else
        patch "/api/v1/registrations/#{registration.id}", params: { registration: { payment_status: "paid" } }, headers: auth_headers, as: :json
      end
      assert_response :success
      assert_equal ["paid", 10_000], registration.reload.values_at(:payment_status, :payment_amount_cents), door
    end
  end

  test "an entry added as already paid is saved with the amount it was accepted at" do
    authenticate_as(users(:super_admin))
    post "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@tournament.slug}/golfers",
         params: { golfer: { name: "Sample Walk-in", email: "walkin@example.test", phone: "+16715550177", team_category: "Male", payment_type: "pay_on_day",
                             payment_status: "paid", payment_method: "cash", registration_status: "confirmed", waiver_accepted_at: Time.current } },
         headers: auth_headers, as: :json
    assert_response :created
    assert_equal 15_000, @tournament.golfers.find_by!(email: "walkin@example.test").payment_amount_cents
  end

  test "the event admin list gives the agreed total to start from" do
    authenticate_as(users(:super_admin))
    golfer = imported_golfer("listed", saved: 10_000, edited: 8_000)
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@tournament.slug}", headers: auth_headers
    assert_equal 8_000, body["golfers"].find { |row| row["id"] == golfer.id }["amount_due_cents"]
  end

  # --- A link emailed before extras were counted --------------------------------

  test "a payment link explains its total before anyone pays: in the answer, in the email and on the payment page" do
    @org.update!(contact_email: "organizer@example.test")
    golfer = golfer_owing("lines", 11_000)
    add_mulligan(golfer)
    golfer.generate_payment_token!
    assert_equal({ kind: "entry", total: 10_000, extra: 1_000 }, link_lines(golfer))

    # An imported entry's extras are on its team registration.
    imported = imported_golfer("lines-imported", saved: 10_000, edited: 13_000)
    GolferAddOn.create!(organization: @org, tournament: @tournament, registration: imported.registration, tournament_add_on: @mulligan, quantity: 1, unit_price_cents: 1_000)
    imported.generate_payment_token!
    assert_equal({ kind: "entry", total: 12_000, extra: 1_000 }, link_lines(imported.reload))
  end

  # --- Coming back to pay ------------------------------------------------------

  test "coming back to an open checkout for the same amount returns to it" do
    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update!(stripe_checkout_session_id: "cs_open")
    earlier = Session.new(id: "cs_open", url: "https://checkout.stripe.test/cs_open", status: "open", payment_status: "unpaid", amount_total: 10_000)
    created = with_stripe(retrieve: earlier) { checkout(token) }
    assert_response :success
    assert_equal "https://checkout.stripe.test/cs_open", body["checkout_url"]
    assert_empty created[:created]
  end

  test "an open checkout for another amount is closed before a new one is made" do
    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update_columns(stripe_checkout_session_id: "cs_old", payment_amount_cents: 9_000)
    earlier = Session.new(id: "cs_old", url: "https://checkout.stripe.test/cs_old", status: "open", payment_status: "unpaid", amount_total: 10_000)
    calls = with_stripe(retrieve: earlier) { checkout(token) }
    assert_equal ["cs_old"], calls[:expired]
    assert_equal 1, calls[:created].size
    assert_equal 9_000, calls[:created].first[:line_items].sum { |line| line[:price_data][:unit_amount] * line[:quantity] }
  end

  test "an entry already paid at checkout is not offered a second payment before the webhook arrives" do
    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update!(stripe_checkout_session_id: "cs_paid")
    calls = with_stripe(retrieve: Session.new(id: "cs_paid", status: "complete", payment_status: "paid", amount_total: 10_000)) { checkout(token) }
    assert_response :unprocessable_entity
    assert_equal "Registration has already been paid", body["error"]
    assert_empty calls[:created]
  end

  test "no second checkout is made while the earlier one can't be read or closed" do
    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update_columns(stripe_checkout_session_id: "cs_old", payment_amount_cents: 9_000)
    calls = with_stripe(retrieve: Stripe::APIConnectionError.new("no answer")) { checkout(token) }
    assert_response :conflict
    assert_equal "payment_checking", body["code"]
    assert_empty calls[:created]

    # Paid between reading it and closing it.
    earlier = Session.new(id: "cs_old", url: "https://checkout.stripe.test/cs_old", status: "open", payment_status: "unpaid", amount_total: 10_000)
    calls = with_stripe(retrieve: earlier, expire: Stripe::InvalidRequestError.new("not open", nil)) { checkout(token) }
    assert_response :conflict
    assert_empty calls[:created]
  end

  test "a checkout made with another account blocks a new one, because it may have been paid there" do
    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update!(stripe_checkout_session_id: "cs_other_account")
    calls = with_stripe(retrieve: Stripe::InvalidRequestError.new("No such checkout session", nil)) { checkout(token) }
    assert_response :conflict
    assert_equal "payment_checking", body["code"]
    assert_empty calls[:created]
  end

  # --- Finding a saved entry again ---------------------------------------------

  test "resume answers with the entry's state and no contact details" do
    token = saved_token(players: 2, add_ons: [{ add_on_id: @mulligan.id, quantity: 1 }])
    @tournament.update!(early_bird_deadline: 1.minute.ago)
    resume(token)
    assert_response :success
    assert_equal "unpaid", body["state"]
    assert_equal 21_000, body.dig("registration", "payment_amount_cents")
    assert_equal ["Player 1", "Player 2"], body.dig("registration", "team_members").pluck("name")
    assert_equal "1× Mulligan", body.dig("registration", "add_ons_summary")
    assert_no_match(/@example\.test|\+1671/, response.body)
    assert_match(/no-store/, response.headers["Cache-Control"])
  end

  test "resume finds the entry after the field is full or registration has closed" do
    token = saved_token(players: 2)
    saved_token(players: 2)
    @tournament.update!(registration_open: false, waitlist_enabled: false)
    resume(token)
    assert_equal "unpaid", body["state"]
  end

  test "resume tells paid, waitlisted, cancelled and refunded entries apart" do
    token = saved_token(players: 1)
    registration = Registration.find_by!(payment_token: token)
    {
      "waitlist" => { registration_status: "waitlist" },
      "paid" => { registration_status: "confirmed", payment_status: "paid" },
      "closed" => { payment_status: "refunded" },
      "cancelled" => { registration_status: "cancelled" }
    }.each do |state, attrs|
      registration.update!(attrs)
      resume(token)
      assert_equal state, body["state"]
    end
  end

  test "a payment that was started is not offered again until the processor says it was not paid" do
    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update!(stripe_checkout_session_id: "cs_started")
    session = ->(status, paid) { Session.new(id: "cs_started", status: status, payment_status: paid, amount_total: 10_000) }
    {
      session.("complete", "unpaid") => "checking",
      Stripe::APIConnectionError.new("no answer") => "checking",
      Stripe::InvalidRequestError.new("No such checkout session", nil) => "checking",
      session.("open", "unpaid") => "unpaid",
      # The payment is saved then and there, without waiting for the webhook.
      session.("complete", "paid") => "paid"
    }.each do |answer, state|
      with_stripe(retrieve: answer) { resume(token) }
      assert_response :success
      assert_equal state, body["state"], answer.inspect
    end
    assert_equal "paid", Registration.find_by!(payment_token: token).payment_status

    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update!(stripe_checkout_session_id: "cs_ended")
    with_stripe(retrieve: Session.new(id: "cs_ended", status: "expired", payment_status: "unpaid")) { resume(token) }
    assert_equal "unpaid", body["state"]
  end

  test "someone sent to an outside payment page is not asked to pay again before the organizer has checked" do
    @tournament.update!(swipe_simple_url: "https://pay.example.test/event")
    token = saved_token(players: 1, payment_type: "swipe_simple")
    pay_outside(token, expected_amount_cents: 9_000)
    assert_response :conflict
    assert_equal 10_000, body["amount_due_cents"]
    resume(token)
    assert_equal "unpaid", body["state"]

    pay_outside(token, expected_amount_cents: 10_000)
    assert_response :success
    resume(token)
    assert_equal "checking", body["state"]
  end

  test "an amount that is not the one on the Pay button is answered, never charged" do
    token = saved_token(players: 1)
    Registration.find_by!(payment_token: token).update!(payment_amount_cents: 16_000)
    calls = with_stripe { checkout(token, expected_amount_cents: 10_000) }
    assert_response :conflict
    assert_equal "total_changed", body["code"]
    assert_equal 16_000, body["amount_due_cents"]
    assert_empty calls[:created]

    calls = with_stripe { checkout(token, expected_amount_cents: 16_000) }
    assert_response :success
    assert_equal 1, calls[:created].size
  end

  # An imported entry is a golfer and a team registration with one token.
  test "an imported entry shows, emails and charges one amount, and one payment settles what the page says" do
    registration = Registration.find_by!(payment_token: saved_token(players: 1))
    token = registration.payment_token
    golfer = @tournament.golfers.create!(
      name: "Player 1", email: "imported@example.test", phone: "+16715550101", team_category: "Male", payment_type: "stripe",
      registration_status: "confirmed", waiver_accepted_at: Time.current, payment_amount_cents: 10_000, payment_token: token
    )
    registration.update!(golfer: golfer, payment_amount_cents: 8_000)

    resume(token)
    assert_equal 8_000, body.dig("registration", "payment_amount_cents")
    assert_match "$80.00", GolferMailer.payment_link_email(golfer.reload).body.encoded
    get "/api/v1/payment_links/#{token}", headers: { "Host" => HOST }
    assert_equal 8_000, body["entry_fee_cents"]
    assert_equal [[8_000, 1]], lines_charged(token)

    # The payment was started on the golfer record. The page must still know about it.
    started = golfer.reload.stripe_checkout_session_id
    with_stripe(retrieve: Session.new(id: started, status: "complete", payment_status: "paid", amount_total: 8_000)) { resume(token) }
    assert_equal "paid", body["state"]
    assert_equal [["paid", 8_000]] * 2, [golfer.reload, registration.reload].map { |record| [record.payment_status, record.payment_amount_cents] }
  end

  test "the emailed amount is the amount charged, add-ons included" do
    @org.update!(contact_email: "organizer@example.test")
    golfer = @tournament.golfers.create!(
      name: "Sample Golfer", email: "link@example.test", phone: "+16715550102", team_category: "Male", payment_type: "stripe",
      registration_status: "confirmed", waiver_accepted_at: Time.current, payment_amount_cents: 11_000
    )
    golfer.generate_payment_token!
    assert_match "$110.00", GolferMailer.payment_link_email(golfer).body.encoded
    assert_match "$110.00", AdminMailer.notify_new_registration_pending_payment(golfer).body.encoded
    calls = with_stripe { post "/api/v1/payment_links/#{golfer.payment_token}/checkout", headers: { "Host" => HOST }, as: :json }
    assert_equal 11_000, calls[:created].first[:line_items].first[:price_data][:unit_amount]
  end

  test "a late notice that a checkout expired leaves a newer checkout alone" do
    registration = Registration.find_by!(payment_token: saved_token(players: 1))
    registration.update!(stripe_checkout_session_id: "cs_first")
    expired = Session.new(id: "cs_first", status: "expired")

    # A second checkout is saved just after the notice has looked the entry up.
    replaced = false
    replace = lambda do |*, payload|
      next if replaced || !payload[:sql].start_with?("SELECT") || !payload[:sql].include?('"registrations"."stripe_checkout_session_id"')

      replaced = true
      Registration.where(id: registration.id).update_all(stripe_checkout_session_id: "cs_second")
    end
    controller = Api::V1::WebhooksController.new
    ActiveSupport::Notifications.subscribed(replace, "sql.active_record") do
      controller.send(:handle_checkout_session_expired, expired, scope_organization_id: @org.id)
    end
    assert replaced
    assert_equal "cs_second", registration.reload.stripe_checkout_session_id

    controller.send(:handle_checkout_session_expired, Session.new(id: "cs_second"), scope_organization_id: @org.id)
    assert_nil registration.reload.stripe_checkout_session_id
  end

  test "a token opens nothing for another event, another organization, or without a token" do
    token = saved_token(players: 1)
    second_event = @org.tournaments.create!(name: "Second Event", slug: "second-event", year: 2027, status: "open", registration_open: true, public_listed: true, entry_fee: 1_000)
    other = Organization.create!(name: "Other Club", slug: "other-club-#{SecureRandom.hex(4)}")
    other.organization_domains.create!(hostname: OTHER_HOST, is_primary: true)
    other_event = other.tournaments.create!(name: "Other Event", slug: "other-event", year: 2027, status: "open", registration_open: true, public_listed: true, entry_fee: 1_000)

    [
      [token, second_event.id, HOST],
      [token, @tournament.id, OTHER_HOST],
      [token, other_event.id, OTHER_HOST],
      ["wrong", @tournament.id, HOST],
      ["", @tournament.id, HOST],
      [nil, @tournament.id, HOST]
    ].each do |value, event_id, host|
      resume(value, event_id: event_id, host: host)
      assert_response :not_found
      assert_equal({ "error" => "Entry not found", "code" => "entry_not_found" }, body)
    end

    resume(token)
    assert_response :success
  end

  def admin_golfer_path(golfer) = "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@tournament.slug}/golfers/#{golfer.id}"

  private

  def body = JSON.parse(response.body)

  def golfer_owing(name, cents)
    @tournament.golfers.create!(
      name: "Sample Golfer", email: "#{name}@example.test", phone: "+16715550142", team_category: "Male", payment_type: "pay_on_day",
      registration_source: "admin", registration_status: "confirmed", waiver_accepted_at: Time.current, payment_amount_cents: cents
    )
  end

  # An imported golfer is linked to the team registration organizers edit.
  def imported_golfer(name, saved:, edited:)
    golfer = golfer_owing(name, saved)
    @tournament.registrations.create!(
      organization: @org, golfer: golfer, registration_source: "admin", registration_status: "confirmed", payment_type: "pay_on_day",
      payment_amount_cents: edited, team_members_attributes: [{ name: "Sample Golfer", email: "#{name}@example.test", phone: "+16715550142" }]
    )
    golfer.reload
  end

  def add_mulligan(golfer)
    GolferAddOn.create!(organization: @org, tournament: @tournament, golfer: golfer, tournament_add_on: @mulligan, quantity: 1, unit_price_cents: 1_000)
  end

  # Checks that the link's answer, the email and the payment page all list the same lines.
  def link_lines(golfer)
    get "/api/v1/payment_links/#{golfer.payment_token}", headers: { "Host" => HOST }
    entry, extra = body["amount_lines"]
    assert_equal ["Mulligan", 1], extra.values_at("name", "quantity")
    assert_equal body["entry_fee_cents"], entry["total_cents"] + extra["total_cents"]

    email = GolferMailer.payment_link_email(golfer).body.encoded
    assert_match(/Entry: \$#{format('%.2f', entry['total_cents'] / 100.0)}/, email)
    assert_match(/Mulligan: \$10\.00/, email)

    calls = with_stripe { post "/api/v1/payment_links/#{golfer.payment_token}/checkout", headers: { "Host" => HOST }, as: :json }
    assert_equal [entry["total_cents"], extra["total_cents"]], calls[:created].first[:line_items].map { |line| line[:price_data][:unit_amount] }
    { kind: entry["kind"], total: entry["total_cents"], extra: extra["total_cents"] }
  end

  def sign_up(players:, payment_type: "stripe", **extra)
    post "/api/v1/tournaments/#{@tournament.id}/registrations",
         params: {
           waiver_accepted: true,
           registration: {
             payment_type: payment_type,
             team_members: (1..players).map { |n| { name: "Player #{n}", email: "p#{n}-#{SecureRandom.hex(4)}@example.test", phone: "+16715550#{100 + n}", waiver_accepted: true } }
           },
           **extra
         },
         headers: { "Host" => HOST }, as: :json
  end

  # Asks for the total first, then agrees to it, as the page does.
  def saved_token(**options)
    sign_up(**options, entry_for: "field", expected_total_cents: -1)
    sign_up(**options, entry_for: "field", expected_total_cents: body.dig("quote", "total_cents"))
    assert_response :created
    body.dig("registration", "payment_token")
  end

  def resume(token, event_id: @tournament.id, host: HOST)
    post "/api/v1/tournaments/#{event_id}/registrations/resume", params: { payment_token: token }, headers: { "Host" => host }, as: :json
  end

  def checkout(token, **extra)
    post "/api/v1/checkout", params: { payment_token: token, **extra }, headers: { "Host" => HOST }, as: :json
  end

  def pay_outside(token, **extra)
    post "/api/v1/checkout/swipe_simple", params: { payment_token: token, **extra }, headers: { "Host" => HOST }, as: :json
  end

  def lines_charged(token)
    calls = with_stripe { checkout(token) }
    assert_response :success
    calls[:created].first[:line_items].map { |line| [line[:price_data][:unit_amount], line[:quantity]] }
  end

  # Stripe is never called: every request it would get is recorded here.
  def with_stripe(retrieve: nil, expire: nil)
    calls = { created: [], expired: [] }
    stubs = {
      create: ->(params, _opts = {}) { calls[:created] << params; Session.new(id: "cs_#{SecureRandom.hex(6)}", url: "https://checkout.stripe.test/new") },
      retrieve: ->(_id, _opts = {}) { retrieve.is_a?(Exception) ? raise(retrieve) : retrieve || raise("unexpected retrieve") },
      expire: ->(id, _params = {}, _opts = {}) { expire ? raise(expire) : calls[:expired] << id }
    }
    originals = stubs.keys.index_with { |name| Stripe::Checkout::Session.method(name) }
    stubs.each { |name, stub| Stripe::Checkout::Session.define_singleton_method(name, &stub) }
    yield
    calls
  ensure
    originals&.each { |name, original| Stripe::Checkout::Session.define_singleton_method(name, original) }
  end
end
