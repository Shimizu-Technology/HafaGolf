# frozen_string_literal: true

require "test_helper"
require "csv"

# What is booked when an organizer marks an entry paid by hand and types no amount: every kind of entry, by
# Cash, Check and Comp, and what each report then says. The rule itself is in app/models/concerns/paid_amount.rb.
#
# `books` is the amount, in cents, that all five totals must show. A comp books nothing and keeps that as its price.
# `main` is what those five totals said on main (62da5a5a), where the window always sent $300:
#   [events list, event page, Paid Teams and its CSV, payment report, settlement].
# They were recorded by running this file on main with PAID_TABLE=record. Main was right where all five are the
# entry's own price, and there nothing may have changed.
class PaidAmountTableTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  FEE = 30_000
  EMPLOYEE_FEE = 5_000
  MULLIGAN = 1_000
  METHODS = %w[cash check comp].freeze
  REPORTS = %i[events_list event_page paid_teams payment_report settlement].freeze
  EVEN = ->(cents) { [cents] * 5 }

  TABLE = {
    "ordinary" => { books: FEE, main: EVEN.(FEE), build: ->(t) { t.golfer } },
    "ordinary, price saved with the entry" => { books: FEE, main: EVEN.(FEE), build: ->(t) { t.golfer(payment_amount_cents: FEE) } },
    "imported at the event's price" => { books: FEE, main: EVEN.(FEE), build: ->(t) { t.imported(FEE, team: FEE) } },
    "imported at $250, its team then edited to $200" => { books: 20_000, main: EVEN.(FEE), build: ->(t) { t.imported(25_000, team: 20_000) } },
    "employee rate" => { books: EMPLOYEE_FEE, main: EVEN.(FEE), build: ->(t) { t.golfer(is_employee: true) } },
    "employee rate and an extra" => { books: EMPLOYEE_FEE + MULLIGAN, main: EVEN.(FEE), build: ->(t) { t.golfer(is_employee: true).tap { |g| t.add_mulligan(g) } } },
    "an extra" => { books: FEE + MULLIGAN, main: EVEN.(FEE), build: ->(t) { t.golfer.tap { |g| t.add_mulligan(g) } } },
    "event without a fee, shown as Free" => { books: 0, main: [0, 0, FEE, FEE, FEE], fee: nil, build: ->(t) { t.golfer } },
    "price saved as $0" => { books: 0, main: EVEN.(FEE), build: ->(t) { t.golfer(payment_amount_cents: 0) } },
    "already paid at the event's price" => { books: FEE, main: EVEN.(FEE), paid: true, build: ->(t) { t.golfer(payment_status: "paid", payment_amount_cents: FEE) } },
    "already paid at $275" => { books: 27_500, main: EVEN.(FEE), paid: true, build: ->(t) { t.golfer(payment_status: "paid", payment_amount_cents: 27_500) } },
    "already paid $0" => { books: 0, main: EVEN.(FEE), paid: true, build: ->(t) { t.golfer(payment_status: "paid", payment_amount_cents: 0) } },
    "older payment without an amount" => { books: FEE, main: EVEN.(FEE), paid: true, saved: nil, build: ->(t) { t.golfer(payment_status: "paid") } },
    "older import without an amount, its team edited to $200" => { books: FEE, main: EVEN.(FEE), paid: true, saved: nil, build: ->(t) { t.imported(nil, team: 20_000, payment_status: "paid") } },
    "on the waitlist" => { books: FEE, main: EVEN.(FEE), door: :check_in, build: ->(t) { t.golfer(registration_status: "waitlist") } },
    "on the waitlist, repriced from $80 to $100" => {
      books: 10_000, main: EVEN.(FEE), door: :check_in,
      build: ->(t) { t.imported(8_000, team: 8_000, registration_status: "waitlist").tap { |g| g.registration.update!(payment_amount_cents: 10_000) } }
    }
  }.freeze

  def setup
    super
    @org = Organization.create!(name: "Paid Table Club", slug: "paid-table-#{SecureRandom.hex(4)}", settings: { "features" => { "employee_pricing" => true } })
    OrganizationPaymentConfig.create!(organization: @org, payment_mode: "offline", processor_provider: "none")
    authenticate_as(users(:super_admin))
    @stripe_key = ENV["PLATFORM_STRIPE_SECRET_KEY"]
  end

  teardown { ENV["PLATFORM_STRIPE_SECRET_KEY"] = @stripe_key }

  TABLE.each do |kind, row|
    test "#{kind}: Cash, Check and Comp" do
      METHODS.each do |method|
        case_name = "#{kind}, #{method}"
        event(fee: row.fetch(:fee, FEE))
        golfer = row[:build].call(self)
        before = golfer.reload.attributes.except("updated_at")
        logged = ActivityLog.count
        clear_enqueued_jobs

        row[:door] == :check_in ? promote(golfer, method) : mark_paid(golfer, method)

        if recording?
          puts "MAIN #{case_name}: #{totals.values.inspect}"
          next
        end

        comp = method == "comp" && !row[:paid]
        books = comp ? 0 : row[:books]
        assert_equal EVEN.(books), totals.values, "#{case_name}: #{REPORTS.join(', ')}"
        assert_equal ["paid", row.fetch(:saved, books)], golfer.reload.values_at(:payment_status, :payment_amount_cents), case_name
        assert_equal row[:books], golfer.agreed_amount_cents, case_name if comp
        if row[:paid]
          assert_equal before, golfer.attributes.except("updated_at"), "#{case_name} was changed"
          assert_equal logged, ActivityLog.count, case_name
          assert_no_enqueued_jobs
        end
        # Where main was right, every report still says the same.
        assert_equal row[:main], totals.values, case_name if !comp && row[:main] == EVEN.(row[:books])
      end
    end
  end

  test "one event with every kind of entry: the five totals are the same, and the sum of the rows" do
    skip if recording?
    rows = TABLE.reject { |_, row| row.key?(:fee) }.values
    event(fee: FEE)
    rows.each_with_index do |row, index|
      golfer = row[:build].call(self)
      method = METHODS[index % 3]
      row[:door] == :check_in ? promote(golfer, method) : mark_paid(golfer, method)
    end
    # A sponsored team is paid through its sponsor, so no entry total counts it.
    golfer(payment_type: "sponsor", payment_status: "paid")
    comps, paid = rows.each_with_index.partition { |row, index| METHODS[index % 3] == "comp" && !row[:paid] }
    assert_equal EVEN.(paid.sum { |row, _| row[:books] }), totals.values
    assert_equal [comps.size] * 5, comp_counts.values
  end

  # Every other way to mark an entry paid by hand uses the same rule.
  OTHER_DOORS = {
    "verify_payment" => ->(t, g) { t.post "/api/v1/golfers/#{g.id}/verify_payment", params: { payment_method: "cash" }, headers: t.auth_headers, as: :json },
    "payment_details" => ->(t, g) { t.post "/api/v1/golfers/#{g.id}/payment_details", params: { payment_method: "cash" }, headers: t.auth_headers, as: :json },
    "update_payment_status" => ->(t, g) { t.post "/api/v1/golfers/#{g.id}/update_payment_status", params: { payment_status: "paid" }, headers: t.auth_headers, as: :json },
    "golfer edit" => ->(t, g) { t.patch "/api/v1/golfers/#{g.id}", params: { golfer: { payment_status: "paid" } }, headers: t.auth_headers, as: :json },
    "event admin edit" => ->(t, g) { t.patch t.admin_golfers_path(g.id), params: { golfer: { payment_status: "paid" } }, headers: t.auth_headers, as: :json }
  }.freeze

  test "every other way to mark an entry paid books the same, and leaves a paid one alone" do
    skip if recording?
    TABLE.reject { |_, row| row[:door] }.each do |kind, row|
      OTHER_DOORS.each do |door, request|
        event(fee: row.fetch(:fee, FEE))
        golfer = row[:build].call(self)
        before = golfer.reload.attributes.except("updated_at")
        clear_enqueued_jobs
        request.call(self, golfer)
        assert_response :success, "#{kind}, #{door}"
        assert_equal ["paid", row.fetch(:saved, row[:books])], golfer.reload.values_at(:payment_status, :payment_amount_cents), "#{kind}, #{door}"
        next unless row[:paid]

        assert_equal before, golfer.attributes.except("updated_at"), "#{kind}, #{door} was changed"
        assert_no_enqueued_jobs
      end
    end
  end

  test "an amount the organizer types is the one booked, zero included" do
    skip if recording?
    [0, 1, 12_345].each do |cents|
      METHODS.each do |method|
        event(fee: FEE)
        mark_paid(golfer, method, cents)
        assert_equal EVEN.(method == "comp" ? 0 : cents), totals.values, "#{method} #{cents}"
      end
      event(fee: FEE)
      promote(golfer(registration_status: "waitlist"), "cash", cents)
      assert_equal EVEN.(cents), totals.values, "check-in #{cents}"
    end
  end

  test "a negative amount, or one that is no whole number of cents, is refused for every method and changes nothing" do
    skip if recording?
    event(fee: FEE)
    unpaid = golfer
    waiting = golfer(registration_status: "waitlist")
    team = imported(FEE, team: FEE).registration
    [-1_000, "-10", "abc", "10.50", 10.5, "1e3", true, 3_000_000_000].each do |bad|
      METHODS.each do |method|
        patch "/api/v1/golfers/#{unpaid.id}/mark_paid", params: { payment_method: method, payment_amount_cents: bad, amount_typed: true }, headers: auth_headers, as: :json
        assert_refused bad, method
      end
      post "/api/v1/golfers/#{unpaid.id}/payment_details", params: { payment_method: "cash", payment_amount_cents: bad, amount_typed: true }, headers: auth_headers, as: :json
      assert_refused bad, "payment_details"
      post "/api/v1/golfers/#{unpaid.id}/update_payment_status", params: { payment_status: "paid", payment_amount_cents: bad, amount_typed: true }, headers: auth_headers, as: :json
      assert_refused bad, "update_payment_status"
      post "/api/v1/golfers/#{waiting.id}/promote_and_checkin", params: { payment_method: "cash", payment_amount_cents: bad, amount_typed: true }, headers: auth_headers, as: :json
      assert_refused bad, "check-in"
      post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "cash", payment_amount_cents: bad, amount_typed: true }, headers: auth_headers, as: :json
      assert_refused bad, "team"
      patch "/api/v1/registrations/#{team.id}", params: { registration: { payment_status: "paid", payment_amount_cents: bad } }, headers: auth_headers, as: :json
      assert_response :unprocessable_entity, "team edit took #{bad.inspect}"
      assert_no_difference("Golfer.count") { add_paid(payment_amount_cents: bad, amount_typed: true) }
      assert_refused bad, "new entry"
    end
    assert_equal ["unpaid", nil], unpaid.reload.values_at(:payment_status, :payment_amount_cents)
    assert_equal ["unpaid", "waitlist"], waiting.reload.values_at(:payment_status, :registration_status)
    assert_equal ["unpaid", FEE], team.reload.values_at(:payment_status, :payment_amount_cents)
  end

  # The ways that take what a window showed or what a person typed. Each gets the entry and what to send with it.
  WINDOWS = {
    "mark_paid" => ->(t, g, sent) { t.patch "/api/v1/golfers/#{g.id}/mark_paid", params: { payment_method: "cash", **sent }, headers: t.auth_headers, as: :json },
    "check-in" => ->(t, g, sent) { t.post "/api/v1/golfers/#{g.id}/promote_and_checkin", params: { mark_paid: true, payment_method: "cash", **sent }, headers: t.auth_headers, as: :json },
    "payment_details" => ->(t, g, sent) { t.post "/api/v1/golfers/#{g.id}/payment_details", params: { payment_method: "cash", **sent }, headers: t.auth_headers, as: :json },
    "update_payment_status" => ->(t, g, sent) { t.post "/api/v1/golfers/#{g.id}/update_payment_status", params: { payment_status: "paid", **sent }, headers: t.auth_headers, as: :json }
  }.freeze

  test "a price changed while the window was open is refused with the new figure, and nothing is saved" do
    skip if recording?
    WINDOWS.each do |door, request|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000, registration_status: "waitlist")
      entry.registration.update!(payment_amount_cents: 10_000)
      before = entry.reload.attributes
      clear_enqueued_jobs

      request.call(self, entry, { shown_amount_cents: 8_000 })
      assert_response :conflict, door
      assert_equal ["amount_changed", 10_000], response.parsed_body.values_at("code", "amount_due_cents"), door
      assert_match "now $100.00, not $80.00", response.parsed_body["error"], door
      assert_equal before, entry.reload.attributes, door
      assert_no_enqueued_jobs

      request.call(self, entry, { shown_amount_cents: 10_000 })
      assert_response :success, door
      assert_equal ["paid", 10_000], entry.reload.values_at(:payment_status, :payment_amount_cents), door
    end
  end

  test "an amount someone typed is booked even if the price changed meanwhile, and a free entry shown as free books 0" do
    skip if recording?
    event(fee: FEE)
    typed = golfer(payment_amount_cents: 10_000)
    WINDOWS["mark_paid"].call(self, typed, { payment_amount_cents: 8_000, amount_typed: true })
    assert_equal ["paid", 8_000], typed.reload.values_at(:payment_status, :payment_amount_cents)
    free = golfer(payment_amount_cents: 0)
    WINDOWS["mark_paid"].call(self, free, { shown_amount_cents: 0 })
    assert_equal ["paid", 0], free.reload.values_at(:payment_status, :payment_amount_cents)
    was_free = golfer(payment_amount_cents: 5_000)
    WINDOWS["mark_paid"].call(self, was_free, { shown_amount_cents: 0 })
    assert_response :conflict
    assert_equal ["unpaid", 5_000], was_free.reload.values_at(:payment_status, :payment_amount_cents)
  end

  test "a walk-in price changed while the window was open is refused too, and nobody is added" do
    skip if recording?
    event(fee: FEE, walkin_fee: 35_000)
    assert_no_difference("Golfer.count") { add_paid({ payment_type: "walk_in" }, shown_amount_cents: 30_000) }
    assert_response :conflict
    assert_equal ["amount_changed", 35_000], response.parsed_body.values_at("code", "amount_due_cents")
    add_paid({ payment_type: "walk_in" }, shown_amount_cents: 35_000)
    assert_response :created
    assert_equal ["paid", 35_000], @event.golfers.sole.values_at(:payment_status, :payment_amount_cents)
  end

  # The pages from before this change fill in $300 by themselves and don't say who typed it.
  test "an amount from a page left open since before the deploy is refused everywhere, and the page must be reloaded" do
    skip if recording?
    event(fee: 25_000)
    outdated = lambda do |where|
      assert_response :conflict, where
      assert_equal "page_outdated", response.parsed_body["code"], where
      assert_match "Reload it", response.parsed_body["error"], where
    end
    WINDOWS.each do |door, request|
      entry = golfer(registration_status: door == "check-in" ? "waitlist" : "confirmed")
      before = entry.reload.attributes
      clear_enqueued_jobs
      request.call(self, entry, { payment_amount_cents: 30_000 })
      outdated.call(door)
      assert_equal before, entry.reload.attributes, door
      assert_no_enqueued_jobs
    end
    assert_no_difference("Golfer.count") { add_paid(payment_amount_cents: 30_000) }
    outdated.call("new entry")

    team = team_only(20_000)
    post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "cash", payment_amount_cents: 30_000 }, headers: auth_headers, as: :json
    outdated.call("team")
    assert_equal ["unpaid", 20_000], team.reload.values_at(:payment_status, :payment_amount_cents)

    paid = golfer(payment_status: "paid", payment_amount_cents: 25_000)
    patch "/api/v1/golfers/#{paid.id}/mark_paid", params: { correction: true, payment_amount_cents: 30_000 }, headers: auth_headers, as: :json
    outdated.call("correction")
    assert_equal 25_000, paid.reload.payment_amount_cents
    assert_equal EVEN.(25_000), totals.values
  end

  test "a payment recorded while a request was reading the entry is left alone, whichever way it is marked paid" do
    skip if recording?
    ways = OTHER_DOORS.merge(WINDOWS.transform_values { |request| ->(t, g) { request.call(t, g, {}) } })
    ways.each do |door, request|
      # A request can read the entry more than once. Someone else records $100 after the first read, then after the second, and so on.
      (1..).each do |nth|
        event(fee: FEE)
        entry = golfer(registration_status: door == "check-in" ? "waitlist" : "confirmed")
        break if paid_after_read(nth, entry) { request.call(self, entry) } == :no_such_read

        assert_includes [200, 422], response.status, "#{door}, read #{nth}"
        assert_equal ["paid", 10_000], entry.reload.values_at(:payment_status, :payment_amount_cents), "#{door}, read #{nth}"
      end
    end
  end

  test "an edit made while someone else records the payment isn't logged as that payment" do
    skip if recording?
    event(fee: FEE)
    entry = golfer
    paid_after_read(1, entry) { patch "/api/v1/golfers/#{entry.id}", params: { golfer: { company: "Sample Company" } }, headers: auth_headers, as: :json }
    assert_response :success
    assert_equal ["paid", 10_000, "Sample Company"], entry.reload.values_at(:payment_status, :payment_amount_cents, :company)
    assert_not ActivityLog.exists?(action: "payment_updated", target_type: "Golfer", target_id: entry.id)
  end

  # An organizer types $10 by mistake, sets the entry back to Unpaid, and the golfer then pays online.
  # `owes` is what the checkout, the payment link and its email must all ask for. `main` is what main (62da5a5a) charged,
  # [checkout, payment link], recorded the same way as above. Main's link left the extras out.
  BACK_TO_UNPAID = {
    "golfer" => { owes: FEE, main: [FEE, FEE], build: ->(t) { t.golfer } },
    "golfer, an extra" => { owes: FEE + MULLIGAN, main: [FEE + MULLIGAN, FEE], build: ->(t) { t.golfer(payment_amount_cents: FEE + MULLIGAN).tap { |g| t.add_mulligan(g) } } },
    "golfer, employee rate" => { owes: EMPLOYEE_FEE, main: [EMPLOYEE_FEE, EMPLOYEE_FEE], build: ->(t) { t.golfer(is_employee: true, payment_amount_cents: EMPLOYEE_FEE) } },
    "golfer saved at $250 before the event went to $300" => { owes: 25_000, main: [FEE, FEE], build: ->(t) { t.golfer(payment_amount_cents: 25_000) } },
    "golfer imported with a team at $200" => { owes: 20_000, main: [FEE, FEE], build: ->(t) { t.imported(20_000, team: 20_000) } },
    "team" => { owes: 20_000, main: [1_000, nil], build: ->(t) { t.team_only(20_000) } }
  }.freeze

  UNPAID_DOORS = {
    "update_payment_status" => ->(t, g) { t.post "/api/v1/golfers/#{g.id}/update_payment_status", params: { payment_status: "unpaid", seen_updated_at: t.seen(g) }, headers: t.auth_headers, as: :json },
    "golfer edit" => ->(t, g) { t.patch "/api/v1/golfers/#{g.id}", params: { golfer: { payment_status: "unpaid" }, seen_updated_at: t.seen(g) }, headers: t.auth_headers, as: :json },
    "event admin edit" => ->(t, g) { t.patch t.admin_golfers_path(g.id), params: { golfer: { payment_status: "unpaid" }, seen_updated_at: t.seen(g) }, headers: t.auth_headers, as: :json }
  }.freeze
  TEAM_UNPAID = { "team edit" => ->(t, r) { t.patch "/api/v1/registrations/#{r.id}", params: { registration: { payment_status: "unpaid" }, seen_updated_at: t.seen(r) }, headers: t.auth_headers, as: :json } }.freeze

  BACK_TO_UNPAID.each do |kind, row|
    test "$10 typed, back to Unpaid, then paid online: #{kind}" do
      take_cards
      (kind == "team" ? TEAM_UNPAID : UNPAID_DOORS).each do |door, request|
        event(fee: FEE)
        entry = row[:build].call(self)
        if entry.is_a?(Golfer)
          mark_paid(entry, "cash", 1_000)
        else
          post "/api/v1/registrations/#{entry.id}/verify_payment", params: { payment_method: "cash", payment_amount_cents: 1_000, amount_typed: true }, headers: auth_headers, as: :json
        end
        assert_equal ["paid", 1_000], entry.reload.values_at(:payment_status, :payment_amount_cents)
        request.call(self, entry)
        assert_response :success, door
        said = response.parsed_body["owes_again"]
        assert_equal "unpaid", entry.reload.payment_status

        if recording?
          puts "MAIN #{kind}, #{door}: #{asked_online(entry).inspect}"
          next
        end
        assert_equal [row[:owes], (row[:owes] if entry.is_a?(Golfer))], asked_online(entry), "#{kind}, #{door}"
        assert_equal [row[:owes]], [entry.amount_due_cents]
        assert_equal 1_000, entry.payment_amount_cents, "the amount stays on record"
        assert_equal EVEN.(0), totals.values, "#{kind}, #{door}: it counts nowhere"
        next unless entry.is_a?(Golfer)

        assert_match format("$%.2f", row[:owes] / 100.0), GolferMailer.payment_link_email(entry).body.encoded
        logged = ActivityLog.where(action: "payment_updated", target_type: "Golfer", target_id: entry.id).last
        assert_equal 1_000, logged.metadata["payment_amount_cents"], door
        next unless door == "event admin edit" # The page people use to do this.

        assert_match format("owes $%.2f", row[:owes] / 100.0), said
        assert_match "$10.00 recorded before no longer counts", said
        assert_match "the price it had before", said
      end
    end
  end

  test "a golfer main set back to unpaid before the deploy owes what main would charge, not the amount left in the record" do
    take_cards
    event(fee: 25_000)
    # What main left: the $300 its window filled in, and the date it was recorded.
    entry = golfer(payment_amount_cents: 30_000, payment_verified_at: 1.day.ago)
    return puts("MAIN set back before the deploy: #{asked_online(entry).inspect}") if recording?

    assert_equal [25_000, 25_000], asked_online(entry)
    mark_paid(entry, "cash")
    assert_equal EVEN.(25_000), totals.values
  end

  # Payments recorded before agreed prices were kept. Nothing says what was agreed.
  test "a payment from before the deploy set back to unpaid is never charged at a guess, and staff are told to check" do
    skip if recording?
    take_cards
    UNPAID_DOORS.each do |door, request|
      event(fee: FEE)
      [golfer(payment_status: "paid", payment_amount_cents: 1_000), imported(1_000, team: 1_000, payment_status: "paid")].each do |entry|
        request.call(self, entry)
        assert_response :success, door
        said = response.parsed_body["owes_again"]
        entry = Golfer.find(entry.id)
        assert_equal ["unpaid", "unpaid"], [entry.payment_status, entry.registration&.payment_status || "unpaid"], door
        # A golfer owes what the event charges. The $10 was saved over the team's price, so nobody is charged a guess.
        owes = (FEE unless entry.registration)
        assert_equal [owes, owes], asked_online(entry), door
        assert_equal 1_000, entry.payment_amount_cents, "the amount stays on record"
        next unless door == "event admin edit"

        assert_match owes ? "If another price was agreed, don't send a payment link" : "Check the amount", said
      end
    end
  end

  test "an imported team set back to unpaid owes its agreed price, on the golfer too" do
    take_cards
    event(fee: FEE)
    entry = imported(FEE, team: 20_000)
    post "/api/v1/registrations/#{entry.registration.id}/verify_payment", params: { payment_method: "cash", payment_amount_cents: 1_000, amount_typed: true }, headers: auth_headers, as: :json
    patch "/api/v1/registrations/#{entry.registration.id}", params: { registration: { payment_status: "unpaid" }, seen_updated_at: seen(entry.registration) }, headers: auth_headers, as: :json
    entry = Golfer.find(entry.id)
    return puts("MAIN imported team: #{asked_online(entry).inspect}") if recording?

    assert_equal %w[unpaid unpaid], [entry.payment_status, entry.registration.payment_status]
    assert_equal [20_000, 20_000], asked_online(entry)
    PaymentAttempt.open.update_all(status: "closed")
    entry.registration.update!(payment_amount_cents: 8_000)
    assert_equal [8_000, 8_000], asked_online(Golfer.find(entry.id)), "a price set by hand afterwards"
  end

  # Main's own calls, before the deploy: what they left in the entry and in its log.
  def set_back_on_main(entry, amount)
    log = ->(action, metadata) { ActivityLog.log(admin: users(:super_admin), action: action, target: entry, details: "Sample", metadata: metadata) }
    log.("payment_marked", { payment_method: "cash", previous_status: "unpaid", payment_amount_cents: amount })
    log.("payment_updated", { previous_status: "paid", new_status: "unpaid" })
    entry.update_columns(payment_status: "unpaid", payment_amount_cents: amount, paid_at: nil, payment_verified_at: nil)
  end

  test "a golfer main set back without leaving a date owes what main would charge, extras included, and today's fee" do
    skip if recording?
    take_cards
    event(fee: 25_000)
    entry = golfer.tap { |g| 5.times { add_mulligan(g) } }
    set_back_on_main(entry, 25_000)
    assert_equal [30_000, 30_000], asked_online(entry.reload)
    entry.update_columns(agreed_amount_cents: nil) # As if nobody had been asked yet.
    @event.update!(entry_fee: 15_000)
    assert_equal [20_000, 20_000], asked_online(Golfer.find(entry.id))
    get admin_event_path, headers: auth_headers
    assert_equal 20_000, response.parsed_body["golfers"].sole["amount_due_cents"]
    mark_paid(entry, "cash")
    assert_equal EVEN.(20_000), totals.values
  end

  test "an entry whose team main set back to unpaid is asked for no amount, and staff type it" do
    take_cards
    event(fee: FEE)
    entry = imported(FEE, team: 1_000)
    entry.registration.update_columns(payment_verified_at: 1.day.ago)
    entry = Golfer.find(entry.id)
    return puts("MAIN team set back before the deploy: #{asked_online(entry).inspect}") if recording?

    assert_equal [nil, nil], asked_online(entry)
    clear_enqueued_jobs
    post "/api/v1/golfers/#{entry.id}/send_payment_link", headers: auth_headers, as: :json
    assert_equal ["422", "amount_to_check"], [response.code, response.parsed_body["code"]]
    post "/api/v1/golfers/bulk_send_payment_links", params: { golfer_ids: [entry.id], tournament_id: @event.id }, headers: auth_headers, as: :json
    assert_equal ["check the amount"], response.parsed_body["skipped_reasons"].pluck("reason")
    assert_no_enqueued_jobs
    get admin_event_path, headers: auth_headers
    row = response.parsed_body["golfers"].sole
    assert row.key?("amount_due_cents")
    assert_nil row["amount_due_cents"]
    before = entry.reload.attributes
    WINDOWS.except("check-in").merge(OTHER_DOORS).each do |door, request|
      door.in?(WINDOWS.keys) ? WINDOWS[door].call(self, entry, {}) : request.call(self, entry)
      assert_equal ["422", "amount_to_check"], [response.code, response.parsed_body["code"]], door
      assert_equal before, entry.reload.attributes, door
    end
    mark_paid(entry, "cash", 20_000)
    assert_equal EVEN.(20_000), totals.values
  end

  test "a team that signed up, set back by main, is verified only with an amount someone types" do
    skip if recording?
    take_cards
    event(fee: FEE)
    team = team_only(1_000)
    team.update_columns(payment_verified_at: 1.day.ago)
    assert_equal [nil, nil], asked_online(team.reload)
    post "/api/v1/tournaments/#{@event.id}/registrations/resume", params: { payment_token: team.payment_token }, headers: { "Host" => HOST }, as: :json
    assert_equal "closed", response.parsed_body["state"]
    verify = ->(sent) { post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "cash", **sent }, headers: auth_headers, as: :json }
    verify.({})
    assert_equal ["422", "amount_to_check"], [response.code, response.parsed_body["code"]]
    assert_equal "unpaid", team.reload.payment_status
    verify.({ payment_amount_cents: 20_000, amount_typed: true })
    assert_equal ["paid", 20_000], team.reload.values_at(:payment_status, :payment_amount_cents)

    full_price = team_only(FEE)
    full_price.update_columns(payment_verified_at: 1.day.ago)
    assert_equal FEE, full_price.reload.amount_due_cents, "it was the full price, so that is what it owes"
  end

  # Only Stripe can give a card payment back.
  test "a captured card payment can't be set to unpaid or changed by hand, whichever way, and keeps its amount" do
    skip if recording?
    take_cards
    event(fee: 8_000)
    entry = golfer(payment_type: "stripe", payment_status: "paid", payment_method: "stripe", payment_amount_cents: 8_000, paid_at: Time.current,
                   stripe_payment_intent_id: "pi_sample", stripe_account_origin: "platform_live")
    team = team_only(8_000, payment_type: "stripe", payment_status: "paid", stripe_payment_intent_id: "pi_team", stripe_account_origin: "platform_live")
    @event.update!(entry_fee: 10_000)
    UNPAID_DOORS.map { |door, request| [door, entry, request] }.push(["team edit", team, TEAM_UNPAID["team edit"]]).each do |door, record, request|
      before = record.reload.attributes
      request.call(self, record)
      assert_response :unprocessable_entity, door
      assert_match "Refund it in Stripe", response.parsed_body["error"], door
      assert_equal before, record.reload.attributes, door
    end
    patch "/api/v1/golfers/#{entry.id}", params: { golfer: { payment_status: "refunded" }, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
    assert_response :unprocessable_entity
    assert_equal 16_000, Settlements::Calculator.call(@event.reload).gross_cents

    # An entry main already let through: not charged again, and Paid brings back the charge.
    entry.update_columns(payment_status: "unpaid")
    assert_equal [nil, nil], asked_online(entry.reload)
    patch "/api/v1/golfers/#{entry.id}/mark_paid", params: { payment_method: "cash", payment_amount_cents: 10_000, amount_typed: true }, headers: auth_headers, as: :json
    assert_response :unprocessable_entity
    assert_match "$80.00 is on record", response.parsed_body["error"]
    OTHER_DOORS["event admin edit"].call(self, entry)
    assert_equal ["paid", 8_000], entry.reload.values_at(:payment_status, :payment_amount_cents)
    assert_equal 16_000, Settlements::Calculator.call(@event.reload).gross_cents
  end

  test "an old page or a page that hasn't seen the payment can't undo it" do
    skip if recording?
    doors = {
      "update_payment_status" => ->(g, sent) { post "/api/v1/golfers/#{g.id}/update_payment_status", params: { payment_status: "unpaid", **sent }, headers: auth_headers, as: :json },
      "golfer edit" => ->(g, sent) { patch "/api/v1/golfers/#{g.id}", params: { golfer: { phone: "+16715550188", payment_status: "unpaid" }, **sent }, headers: auth_headers, as: :json },
      "event admin edit" => ->(g, sent) { patch admin_golfers_path(g.id), params: { golfer: { phone: "+16715550188", payment_status: "unpaid" }, **sent }, headers: auth_headers, as: :json }
    }
    doors.each do |door, request|
      event(fee: FEE)
      entry = golfer
      page = seen(entry)
      travel 1.minute
      mark_paid(entry, "cash", 8_000)
      [{ seen_updated_at: page }, {}, { seen_updated_at: "not a date" }].each do |sent|
        before = entry.reload.attributes
        request.call(entry, sent)
        assert_equal ["409", "page_outdated"], [response.code, response.parsed_body["code"]], door
        assert_match "Reload the page", response.parsed_body["error"], door
        assert_equal before, entry.reload.attributes, door
      end
      page = seen(entry)
      travel 1.minute
      patch "/api/v1/golfers/#{entry.id}/mark_paid", params: { correction: true, payment_amount_cents: 10_000, amount_typed: true, seen_updated_at: page }, headers: auth_headers, as: :json
      request.call(entry, { seen_updated_at: page })
      assert_response :conflict, "#{door}: the amount was corrected meanwhile"
      assert_equal ["paid", 10_000], entry.reload.values_at(:payment_status, :payment_amount_cents), door
    end
  end

  test "a payment recorded while an edit was reading the entry isn't undone" do
    skip if recording?
    UNPAID_DOORS.each do |door, request|
      (1..).each do |nth|
        event(fee: FEE)
        entry = golfer
        @page = seen(entry)
        outcome = paid_after_read(nth, entry) { request.call(self, entry) }
        @page = nil
        break if outcome == :no_such_read

        assert_equal ["paid", 10_000], entry.reload.values_at(:payment_status, :payment_amount_cents), "#{door}, read #{nth}"
      end
    end
  end

  test "the $300 the old window saved by itself counts at the event's fee until staff say what was paid" do
    skip if recording?
    event(fee: 25_000)
    cash = old_window("cash")
    old_window("check") # The window showed the amount for a check.
    golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: 30_000) # Not from that window.
    typed = golfer
    mark_paid(typed, "cash", 30_000)
    assert_equal [cash.id], rows.values.select { |row| row.key?("amount_to_confirm_cents") }.pluck("id")
    assert_equal EVEN.(25_000 + (3 * 30_000)), totals.values
    assert_equal 30_000, cash.reload.payment_amount_cents, "nothing is rewritten"

    { 25_000 => 25_000, 30_000 => 30_000 }.each_key do |paid|
      event(fee: 25_000)
      entry = old_window("cash")
      correct(entry, paid)
      assert_response :success
      assert_equal EVEN.(paid), totals.values
      assert_not rows[entry.id].key?("amount_to_confirm_cents")
    end

    event(fee: 30_000)
    assert_not old_window("cash").filled_in_amount?, "$300 is the price"
  end

  # Every way to edit an entry that already has a payment.
  EDITS = {
    "golfer edit" => ->(t, g, fields, sent) { t.patch "/api/v1/golfers/#{g.id}", params: { golfer: fields, **sent }, headers: t.auth_headers, as: :json },
    "event admin edit" => ->(t, g, fields, sent) { t.patch t.admin_golfers_path(g.id), params: { golfer: fields, **sent }, headers: t.auth_headers, as: :json }
  }.freeze

  test "editing the method or the type of such a payment clears no warning and adds no revenue" do
    skip if recording?
    EDITS.each do |door, request|
      event(fee: 25_000, walkin_fee: 30_000)
      entry = old_window("cash")
      edit = ->(fields) { request.call(self, entry, fields, { seen_updated_at: seen(entry) }) }
      edit.({ payment_method: "check" })
      assert_response :success, door
      assert_equal "check", entry.reload.payment_method
      assert rows[entry.id].key?("amount_to_confirm_cents"), "#{door}: it still has to be checked"
      assert_equal EVEN.(25_000), totals.values, door

      edit.({ payment_type: "walk_in" })
      assert_response :unprocessable_entity, door
      assert_match "say what was paid", response.parsed_body["error"], door
      assert_equal EVEN.(25_000), totals.values, door

      correct(entry, 30_000)
      assert_not rows[entry.id].key?("amount_to_confirm_cents")
      assert_equal EVEN.(30_000), totals.values, door

      event(fee: 25_000)
      seen_by_staff = old_window("check")
      request.call(self, seen_by_staff, { payment_method: "cash" }, { seen_updated_at: seen(seen_by_staff) })
      assert_equal EVEN.(30_000), totals.values, "#{door}: the window showed this amount"
    end
  end

  test "a correction from a page that doesn't show the payment as it is now saves nothing" do
    skip if recording?
    changes = {
      "set to Unpaid" => ->(g) { UNPAID_DOORS["event admin edit"].call(self, g) },
      "refunded" => ->(g) { post "/api/v1/golfers/#{g.id}/mark_refunded", params: { seen_updated_at: seen(g) }, headers: auth_headers, as: :json },
      "corrected" => ->(g) { correct(g, 20_000) },
      "another method" => ->(g) { EDITS["golfer edit"].call(self, g, { payment_method: "check" }, { seen_updated_at: seen(g) }) },
      "nothing, but the page doesn't say what it saw" => nil
    }
    changes.each do |change, made_elsewhere|
      event(fee: 25_000)
      entry = old_window("cash")
      page = (seen(entry) if made_elsewhere)
      travel 1.minute
      made_elsewhere&.call(entry)
      assert_response :success, change if made_elsewhere
      before, counted, logged = entry.reload.attributes, totals.values, ActivityLog.count
      correct(entry, 25_000, page)
      assert_equal ["409", "page_outdated"], [response.code, response.parsed_body["code"]], change
      assert_match "Reload the page", response.parsed_body["error"], change
      assert_equal [before, counted, logged], [entry.reload.attributes, totals.values, ActivityLog.count], change
    end
  end

  test "a recorded payment's method, type, amount or status changes only from a page that shows it as it is now" do
    skip if recording?
    golfer_ways = EDITS.flat_map do |door, request|
      [{ payment_method: "check" }, { payment_type: "walk_in" }, { payment_status: "refunded" }, { payment_status: "unpaid" }].map do |fields|
        ["#{door} #{fields}", ->(g, sent) { request.call(self, g, fields, sent) }]
      end
    end.to_h.merge(
      "mark_refunded" => ->(g, sent) { post "/api/v1/golfers/#{g.id}/mark_refunded", params: sent, headers: auth_headers, as: :json },
      "event admin refund" => ->(g, sent) { post "#{admin_golfers_path(g.id)}/refund", params: sent, headers: auth_headers, as: :json },
      "correction" => ->(g, sent) { patch "/api/v1/golfers/#{g.id}/mark_paid", params: { correction: true, payment_amount_cents: 1, amount_typed: true, **sent }, headers: auth_headers, as: :json }
    )
    team_ways = {
      "team method" => ->(r, sent) { patch "/api/v1/registrations/#{r.id}", params: { registration: { payment_method: "check" }, **sent }, headers: auth_headers, as: :json },
      "team amount" => ->(r, sent) { post "/api/v1/registrations/#{r.id}/verify_payment", params: { correction: true, payment_amount_cents: 1, amount_typed: true, **sent }, headers: auth_headers, as: :json },
      "team refund" => ->(r, sent) { post "/api/v1/registrations/#{r.id}/refund", params: sent, headers: auth_headers, as: :json }
    }
    golfer_ways.merge(team_ways).each do |way, request|
      event(fee: FEE)
      paid = { payment_status: "paid", payment_method: "cash", paid_at: Time.current }
      entry = way.start_with?("team") ? team_only(20_000, **paid) : golfer(payment_amount_cents: 20_000, **paid)
      page = seen(entry)
      travel 1.minute
      entry.update!(payment_method: "swipesimple")
      [{}, { seen_updated_at: page }].each do |sent|
        before = entry.reload.attributes
        request.call(entry, sent)
        assert_equal ["409", "page_outdated"], [response.code, response.parsed_body["code"]], "#{way} #{sent}"
        assert_equal before, entry.reload.attributes, way
      end
      request.call(entry, { seen_updated_at: seen(entry) })
      assert_response :success, way
    end
  end

  test "an ordinary edit of a paid team leaves its amount, and says how to change it" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000, payment_status: "paid", payment_method: "cash", paid_at: Time.current)
    patch "/api/v1/registrations/#{team.id}", params: { registration: { payment_amount_cents: 1 }, seen_updated_at: seen(team) }, headers: auth_headers, as: :json
    assert_response :unprocessable_entity
    assert_match "correction", response.parsed_body["error"]
    assert_equal 20_000, team.reload.payment_amount_cents
  end

  test "a refunded payment isn't marked paid again by a window that takes a first payment" do
    skip if recording?
    ways = WINDOWS.transform_values { |request| ->(g) { request.call(self, g, {}) } }
    ways["verify_payment"] = ->(g) { OTHER_DOORS["verify_payment"].call(self, g) }
    ways.each do |door, request|
      event(fee: FEE)
      entry = golfer(payment_status: "refunded", payment_amount_cents: 20_000, refund_amount_cents: 20_000, payment_method: "cash",
                     registration_status: door == "check-in" ? "waitlist" : "confirmed")
      before = entry.reload.attributes
      request.call(entry)
      assert_response :unprocessable_entity, door
      assert_match "refunded", response.parsed_body["error"], door
      assert_equal before, entry.reload.attributes, door
    end
  end

  test "a payment verified at the door is refused when the price isn't the one shown" do
    skip if recording?
    event(fee: FEE)
    { "golfers" => golfer(payment_amount_cents: 10_000), "registrations" => team_only(10_000) }.each do |kind, entry|
      verify = ->(shown) { post "/api/v1/#{kind}/#{entry.id}/verify_payment", params: { payment_method: "cash", shown_amount_cents: shown }, headers: auth_headers, as: :json }
      verify.(8_000)
      assert_equal ["409", "amount_changed", 10_000], [response.code, *response.parsed_body.values_at("code", "amount_due_cents")], kind
      assert_equal "unpaid", entry.reload.payment_status
      verify.(10_000)
      assert_equal ["paid", 10_000], entry.reload.values_at(:payment_status, :payment_amount_cents), kind
    end
  end

  test "the second desk to take a payment is told what is already on record" do
    skip if recording?
    event(fee: FEE)
    { "golfers" => golfer, "registrations" => team_only(10_000) }.each do |kind, entry|
      take = ->(cents, method) { post "/api/v1/#{kind}/#{entry.id}/verify_payment", params: { payment_method: method, payment_amount_cents: cents, amount_typed: true }, headers: auth_headers, as: :json }
      take.(10_000, "cash")
      assert_response :success
      assert_nil response.parsed_body["already_paid"], kind
      take.(8_000, "check")
      answer = response.parsed_body
      assert_equal true, answer["already_paid"], kind
      assert_equal [10_000, "cash", users(:super_admin).name], (answer["registration"] || answer).values_at("payment_amount_cents", "payment_method", "payment_verified_by_name"), kind
    end
  end

  test "a team shows what it owes, extras included, before it is verified" do
    skip if recording?
    event(fee: FEE)
    team = team_only(12_000)
    get "/api/v1/tournaments/#{@event.id}/registrations", headers: auth_headers
    assert_equal 12_000, response.parsed_body["registrations"].sole["amount_due_cents"]
    team.update_columns(payment_verified_at: Time.current) # Set back to unpaid, so nothing says what it owes.
    get "/api/v1/tournaments/#{@event.id}/registrations", headers: auth_headers
    assert_equal [nil, true], response.parsed_body["registrations"].sole.then { |row| [row["amount_due_cents"], row.key?("amount_due_cents")] }
  end

  test "a correction never takes a first payment, and needs the version and an amount" do
    skip if recording?
    event(fee: FEE)
    ways = {
      "golfer" => ->(entry, cents, page) { patch "/api/v1/golfers/#{entry.id}/mark_paid", params: { correction: true, payment_method: "cash", payment_amount_cents: cents, amount_typed: true, seen_updated_at: page }.compact, headers: auth_headers, as: :json },
      "team" => ->(entry, cents, page) { post "/api/v1/registrations/#{entry.id}/verify_payment", params: { correction: true, payment_amount_cents: cents, amount_typed: true, seen_updated_at: page }.compact, headers: auth_headers, as: :json }
    }
    ways.each do |kind, request|
      entry = kind == "team" ? team_only(10_000) : golfer(payment_amount_cents: 10_000)
      before = entry.reload.attributes
      [[nil, nil], [9_000, nil], [nil, seen(entry)], [9_000, seen(entry)]].each do |cents, page|
        request.call(entry, cents, page)
        assert_equal ["409", "page_outdated"], [response.code, response.parsed_body["code"]], "#{kind}: #{cents.inspect}, #{page.inspect}"
        assert_equal before, entry.reload.attributes, kind
      end

      entry.update!(payment_status: "paid", payment_method: "cash")
      before = entry.reload.attributes
      request.call(entry, 9_000, nil)
      assert_response :conflict, kind
      [nil, ""].each do |blank|
        request.call(entry, blank, seen(entry))
        assert_response :unprocessable_entity, kind
        assert_match(/type the amount/i, response.parsed_body["error"], kind)
      end
      assert_equal before, entry.reload.attributes, kind
      request.call(entry, 9_000, seen(entry))
      assert_response :success, kind
      assert_equal 9_000, entry.reload.payment_amount_cents, kind
    end
  end

  test "of two hand refunds sent from the same page, only the first is saved" do
    skip if recording?
    event(fee: FEE)
    team = team_only(10_000, payment_status: "paid", payment_method: "cash", paid_at: Time.current)
    page = seen(team)
    travel 1.minute
    original = Payments::StripeReconciler.method(:apply_admin_refund!)
    # The other refund is saved after this one read the entry and before it locks it.
    Payments::StripeReconciler.define_singleton_method(:apply_admin_refund!) do |record:, **options, &block|
      Registration.where(id: record.id).update_all(refund_amount_cents: 4_000, updated_at: Time.current)
      original.call(record: record, **options, &block)
    end
    begin
      post "/api/v1/registrations/#{team.id}/refund", params: { amount_cents: 4_000, seen_updated_at: page }, headers: auth_headers, as: :json
    ensure
      Payments::StripeReconciler.define_singleton_method(:apply_admin_refund!, original)
    end
    assert_equal ["409", "page_outdated"], [response.code, response.parsed_body["code"]]
    assert_equal 4_000, team.reload.refund_amount_cents
  end

  test "a refunded or disputed entry can't be sent to the outside payment page" do
    skip if recording?
    @org.organization_domains.create!(hostname: HOST, is_primary: true)
    event(fee: FEE, swipe_simple_url: "https://swipesimple.test/pay")
    %w[refunded disputed].product([:golfer, :team]).each do |status, kind|
      paid = { payment_status: status, payment_method: "cash", paid_at: Time.current }
      entry = kind == :team ? team_only(10_000, **paid) : golfer(payment_amount_cents: 10_000, **paid)
      entry.generate_payment_token!
      before = entry.reload.attributes
      post "/api/v1/checkout/swipe_simple", params: { payment_token: entry.payment_token }, headers: { "Host" => HOST }, as: :json
      assert_response :unprocessable_entity, "#{status} #{kind}"
      assert_match status, response.parsed_body["error"]
      assert_equal before, entry.reload.attributes, "#{status} #{kind}"
    end
    entry = golfer(payment_amount_cents: 10_000)
    entry.generate_payment_token!
    post "/api/v1/checkout/swipe_simple", params: { payment_token: entry.payment_token }, headers: { "Host" => HOST }, as: :json
    assert_response :success
  end

  test "a golfer never marked paid still owes the price saved with the entry" do
    skip if recording?
    take_cards
    event(fee: FEE)
    assert_equal [25_000, 25_000], asked_online(golfer(payment_amount_cents: 25_000))
  end

  test "an edit that marks an entry paid with the amount sent empty books the amount saved with it" do
    skip if recording?
    event(fee: FEE)
    team = team_only(31_000)
    patch "/api/v1/registrations/#{team.id}", params: { registration: { payment_status: "paid", payment_amount_cents: nil } }, headers: auth_headers, as: :json
    assert_response :success
    assert_equal ["paid", 31_000], team.reload.values_at(:payment_status, :payment_amount_cents)
  end

  test "a paid entry changes only by a correction, which books the new amount and emails nothing" do
    skip if recording?
    event(fee: FEE)
    paid = golfer(payment_status: "paid", payment_amount_cents: 27_500, payment_method: "check", receipt_number: "104")
    clear_enqueued_jobs
    # A page that was open before it was paid.
    mark_paid(paid, "cash", 1_000)
    assert response.parsed_body["already_paid"]
    assert_equal [27_500, "check", "104"], paid.reload.values_at(:payment_amount_cents, :payment_method, :receipt_number)

    correct(paid, 25_000)
    assert_response :success
    assert_equal [25_000, "check", "104"], paid.reload.values_at(:payment_amount_cents, :payment_method, :receipt_number)
    assert_equal EVEN.(25_000), totals.values
    assert_no_enqueued_jobs

    paid.update_columns(stripe_payment_intent_id: "pi_sample")
    correct(paid, 1)
    assert_response :unprocessable_entity
    assert_equal 25_000, paid.reload.payment_amount_cents
  end

  test "an entry added as already paid books what was typed, or the price it was added at" do
    skip if recording?
    [
      [{}, { payment_type: "pay_on_day" }, FEE],
      [{ payment_amount_cents: 12_000, amount_typed: true }, { payment_type: "pay_on_day" }, 12_000],
      [{ payment_amount_cents: 0, amount_typed: true }, { payment_type: "walk_in" }, 0],
      [{}, { payment_type: "walk_in" }, 35_000]
    ].each do |params, attributes, books|
      event(fee: FEE, walkin_fee: 35_000)
      add_paid(attributes, **params)
      assert_response :created
      added = @event.golfers.sole
      assert_equal [books, "cash", users(:super_admin).id], added.values_at(:payment_amount_cents, :payment_method, :payment_verified_by_id)
      assert_equal 1, ActivityLog.where(action: "payment_marked", target_type: "Golfer", target_id: added.id).count
      # The windows then call mark_paid, which an older API needs. Here it changes nothing.
      mark_paid(added, "cash", 1)
      assert_equal EVEN.(books), totals.values
    end
  end

  test "a team that signed up books the same way, and the events list and settlement agree" do
    skip if recording?
    { nil => FEE, 0 => 0, 20_000 => 20_000 }.each do |saved, books|
      event(fee: FEE)
      team = team_only(saved)
      post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "cash" }, headers: auth_headers, as: :json
      assert_response :success
      assert_equal books, team.reload.payment_amount_cents
      assert_equal [books, books], totals.values_at(:events_list, :settlement)

      @event.update!(entry_fee: 1)
      post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "cash", payment_amount_cents: 5, amount_typed: true }, headers: auth_headers, as: :json
      assert_equal books, team.reload.payment_amount_cents
    end
  end

  test "an event fee with cents is shown and booked, and the events list still opens" do
    skip if recording?
    event(fee: 12_550)
    assert_equal "$125.50/player", @event.formatted_entry_fee_display
    mark_paid(golfer, "cash")
    assert_equal EVEN.(12_550), totals.values
  end

  test "a visitor's sign-up can't mark itself paid or sponsored" do
    skip if recording?
    event(fee: FEE)
    @event.update!(status: "open", registration_open: true)
    entry = { name: "Visitor", email: "visitor@example.test", phone: "671-555-0100", team_category: "Co-Ed", payment_type: "pay_on_day", payment_status: "paid" }
    send_form = ->(golfer) { post "/api/v1/golfers", params: { tournament_id: @event.id, waiver_accepted: true, golfer: golfer }, as: :json }

    send_form.(entry)
    assert_response :created
    assert_equal "unpaid", @event.golfers.sole.payment_status
    send_form.(entry.merge(payment_type: "sponsor", email: "second@example.test"))
    assert_response :unprocessable_entity
    assert_equal EVEN.(0), totals.values
  end

  test "someone at the door sees what is owed, and not what was paid" do
    skip if recording?
    event(fee: FEE)
    owing = golfer(payment_amount_cents: 20_000)
    paid = golfer(payment_status: "paid", payment_amount_cents: 27_500)
    helper = User.create!(email: "door-#{SecureRandom.hex(4)}@example.test", name: "Door Helper", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
    @org.add_member(helper, role: "checkin_volunteer")
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}", headers: { "Authorization" => "Bearer test_token_#{helper.id}" }
    assert_response :success
    rows = response.parsed_body["golfers"].index_by { |row| row["id"] }
    assert_equal 20_000, rows[owing.id]["amount_due_cents"]
    assert rows[paid.id].key?("amount_due_cents")
    assert_nil rows[paid.id]["amount_due_cents"]
    assert_not rows[paid.id].key?("booked_amount_cents")
  end

  test "an imported team marked paid on its registration is paid once, on the golfer the reports and links read" do
    skip if recording?
    event(fee: FEE)
    entry = imported(8_000, team: 8_000)
    post "/api/v1/registrations/#{entry.registration.id}/verify_payment", params: { payment_method: "cash", shown_amount_cents: 8_000 }, headers: auth_headers, as: :json
    assert_response :success
    assert_equal ["paid", 8_000], response.parsed_body["registration"].values_at("payment_status", "payment_amount_cents")
    assert_equal ["paid", 8_000, "cash"], entry.reload.values_at(:payment_status, :payment_amount_cents, :payment_method)
    assert_equal EVEN.(8_000), totals.values
    assert_no_enqueued_jobs { post "/api/v1/golfers/bulk_send_payment_links", params: { golfer_ids: [entry.id], tournament_id: @event.id }, headers: auth_headers, as: :json }
    assert_equal 0, response.parsed_body["sent_count"].to_i

    # Paid on the golfer before the two were kept in step.
    older = imported(8_000, team: 8_000)
    Golfer.where(id: older.id).update_all(payment_status: "paid", payment_amount_cents: 7_000)
    post "/api/v1/registrations/#{older.registration.id}/verify_payment", params: { payment_method: "check" }, headers: auth_headers, as: :json
    assert_equal ["paid", 7_000], older.reload.values_at(:payment_status, :payment_amount_cents)
    assert_equal ["paid", 7_000], older.registration.reload.values_at(:payment_status, :payment_amount_cents)
  end

  test "each way to mark an imported golfer paid or unpaid does the same to its team registration" do
    skip if recording?
    OTHER_DOORS.each do |door, request|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000)
      request.call(self, entry)
      assert_equal [["paid", 8_000]] * 2, both(entry), door
    end
    UNPAID_DOORS.each do |door, request|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000)
      mark_paid(entry, "cash", 1_000)
      assert_equal [["paid", 1_000]] * 2, both(entry), door
      request.call(self, entry)
      assert_equal [["unpaid", 1_000]] * 2, both(entry), "#{door}: the amount stays on record"
      assert_equal [8_000] * 2, [entry, entry.registration].map(&:amount_due_cents), door
    end
  end

  # Paid by the old window on the golfer alone: $300, no price kept, and a team that still owes $200.
  def half_paid(team: 20_000)
    imported(FEE, team: team).tap do |entry|
      Golfer.where(id: entry.id).update_all(payment_status: "paid", payment_method: "cash", payment_amount_cents: 30_000, paid_at: Time.current)
      entry.reload
    end
  end

  test "correcting or completing a payment only the golfer had keeps the team's price" do
    skip if recording?
    {
      "corrected" => [1_000, ->(entry) { correct(entry, 1_000) }],
      "verified on the team" => [30_000, ->(entry) { post "/api/v1/registrations/#{entry.registration.id}/verify_payment", params: { payment_method: "cash" }, headers: auth_headers, as: :json }]
    }.each do |what, (booked, request)|
      event(fee: FEE)
      entry = half_paid
      request.call(entry)
      assert_response :success, what
      assert_equal [["paid", booked]] * 2, both(entry), what
      assert_equal [20_000] * 2, [entry, entry.registration].map(&:agreed_amount_cents), what

      patch "/api/v1/golfers/#{entry.id}", params: { golfer: { payment_status: "unpaid" }, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
      assert_response :success, what
      assert_equal [["unpaid", booked]] * 2, both(entry), what
      assert_equal [20_000] * 2, [entry, entry.registration].map(&:amount_due_cents), "#{what}: it owes the team's price again"
    end
  end

  test "an entry whose team was paid before the two were kept in step isn't paid a second time" do
    skip if recording?
    doors = {
      "team" => ->(entry) { post "/api/v1/registrations/#{entry.registration.id}/verify_payment", params: { payment_method: "check", payment_amount_cents: 9_000, amount_typed: true }, headers: auth_headers, as: :json },
      "golfer" => ->(entry) { patch "/api/v1/golfers/#{entry.id}/mark_paid", params: { payment_method: "check", payment_amount_cents: 9_000, amount_typed: true }, headers: auth_headers, as: :json }
    }
    doors.each do |door, request|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000)
      Registration.where(id: entry.registration.id).update_all(payment_status: "paid", payment_method: "cash", payment_amount_cents: 7_000)
      request.call(entry)
      assert_response :success, door
      assert response.parsed_body["already_paid"], door
      assert_equal [["paid", 7_000]] * 2, both(entry), door
    end
  end

  test "a captured card payment main set back to unpaid can't come back as a comp" do
    skip if recording?
    event(fee: FEE)
    entry = golfer(payment_amount_cents: 20_000, stripe_payment_intent_id: "pi_sample")
    patch "/api/v1/golfers/#{entry.id}/mark_paid", params: { payment_method: "comp" }, headers: auth_headers, as: :json
    assert_response :unprocessable_entity
    assert_equal ["unpaid", 20_000], entry.reload.values_at(:payment_status, :payment_amount_cents)
  end

  test "a team edited to a paid comp by its type alone is a comp on its golfer too" do
    skip if recording?
    event(fee: FEE)
    entry = imported(8_000, team: 8_000)
    patch "/api/v1/registrations/#{entry.registration.id}", params: { registration: { payment_type: "comp", payment_status: "paid", payment_method: "" }, seen_updated_at: seen(entry.registration) }, headers: auth_headers, as: :json
    assert_response :success
    assert_equal [1] * 5, comp_counts.values
    assert_equal EVEN.(0), totals.values
  end

  test "someone with finance access can set a team's payment back to unpaid, from a page that shows it" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000)
    path = "/api/v1/registrations/#{team.id}/update_payment_status"
    post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "comp" }, headers: auth_headers, as: :json
    people = { "treasurer" => { "manage_finances" => true }, "desk" => { "verify_door_payment" => true } }.to_h do |name, permissions|
      person = User.create!(email: "#{name}-#{SecureRandom.hex(4)}@example.test", name: "Sample Person", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
      @org.add_member(person, role: "member").update!(permissions: permissions)
      [name, { "Authorization" => "Bearer test_token_#{person.id}" }]
    end
    stranger = User.create!(email: "other-#{SecureRandom.hex(4)}@example.test", name: "Sample Stranger", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
    Organization.create!(name: "Other Club", slug: "other-#{SecureRandom.hex(4)}").add_admin(stranger)

    [people["desk"], { "Authorization" => "Bearer test_token_#{stranger.id}" }].each do |who|
      post path, params: { payment_status: "unpaid", seen_updated_at: seen(team) }, headers: who, as: :json
      assert_includes [403, 404], response.status
    end
    post path, params: { payment_status: "unpaid" }, headers: people["treasurer"], as: :json
    assert_response :conflict
    post path, params: { payment_status: "paid", seen_updated_at: seen(team) }, headers: people["treasurer"], as: :json
    assert_response :unprocessable_entity
    assert_equal "paid", team.reload.payment_status

    post path, params: { payment_status: "unpaid", seen_updated_at: seen(team) }, headers: people["treasurer"], as: :json
    assert_response :success
    assert_equal ["unpaid", 20_000], response.parsed_body["registration"].values_at("payment_status", "amount_due_cents")
    post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "cash", shown_amount_cents: 20_000 }, headers: auth_headers, as: :json
    assert_equal EVEN.(20_000), totals.values
  end

  test "every payment on the event page can be changed with the version that page was sent" do
    skip if recording?
    event(fee: FEE)
    [golfer, team_only(20_000), imported(8_000, team: 8_000)].each do |entry|
      group, path = entry.is_a?(Golfer) ? %w[golfers golfers] : %w[teams registrations]
      page = lambda do
        get admin_event_path, headers: auth_headers
        response.parsed_body[group].find { |row| row["id"] == entry.id }
      end
      send_page = lambda do |verb, action, sent|
        public_send(verb, "/api/v1/#{path}/#{entry.id}/#{action}", params: { **sent, seen_updated_at: page.call["updated_at"] }, headers: auth_headers, as: :json)
        assert_response :success, "#{path}: #{action}"
      end
      pay, take = path == "golfers" ? [:patch, "mark_paid"] : [:post, "verify_payment"]
      public_send(pay, "/api/v1/#{path}/#{entry.id}/#{take}", params: { payment_method: "cash", payment_amount_cents: 5_000, amount_typed: true }, headers: auth_headers, as: :json)
      send_page.call(pay, take, { correction: true, payment_amount_cents: 6_500, amount_typed: true })
      assert_equal 6_500, page.call["booked_amount_cents"], path
      send_page.call(:post, "update_payment_status", { payment_status: "unpaid" })
      assert_equal "unpaid", page.call["payment_status"], path
    end
  end

  # The web tests open the Payments page with this file, so they can't pass on a field the server doesn't send.
  test "the web tests' event page has the fields the server sends" do
    skip if recording?
    event(fee: FEE)
    golfer
    team_only(20_000)
    get admin_event_path, headers: auth_headers
    saved = JSON.parse(Rails.root.join("../web/src/test/eventPage.json").read)
    %w[golfers teams].each { |group| assert_equal response.parsed_body[group].sole.keys.sort, saved[group].sole.keys.sort, group }
  end

  test "setting to unpaid is only for a paid entry, and a second press changes and logs nothing" do
    skip if recording?
    [["golfers", -> { golfer }], ["registrations", -> { team_only(20_000) }]].each do |path, build|
      event(fee: FEE)
      entry = build.call
      undo = lambda do |page = seen(entry)|
        post "/api/v1/#{path}/#{entry.id}/update_payment_status", params: { payment_status: "unpaid", seen_updated_at: page }, headers: auth_headers, as: :json
      end
      post "/api/v1/#{path}/#{entry.id}/verify_payment", params: { payment_method: "cash" }, headers: auth_headers, as: :json
      page = seen(entry)
      assert_difference("ActivityLog.count", 1, path) { undo.call(page) }
      before = entry.reload.attributes
      assert_no_difference("ActivityLog.count", path) { undo.call(page) }
      assert_response :success, path
      assert_equal before, entry.reload.attributes, path

      %w[refunded disputed].each do |status|
        entry.update_columns(payment_status: status, refund_amount_cents: 500)
        before = entry.reload.attributes
        assert_no_difference("ActivityLog.count", path) { undo.call }
        assert_response :unprocessable_entity, "#{path}: #{status}"
        assert_equal before, entry.reload.attributes, "#{path}: #{status}"
      end
    end
  end

  test "a cancelled entry's payment can be put right after the same email signs up again, and the entry can't come back" do
    skip if recording?
    [["golfers", -> { golfer }], ["golfers", -> { imported(8_000, team: 8_000) }], ["registrations", -> { team_only(8_000, registration_source: "public") }]].each_with_index do |(path, build), i|
      event(fee: FEE)
      entry = build.call
      change = lambda do |verb, action, sent|
        public_send(verb, "/api/v1/#{path}/#{entry.id}#{action}", params: { **sent, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json)
      end
      pay = path == "golfers" ? [:patch, "/mark_paid"] : [:post, "/verify_payment"]
      wrap = path == "golfers" ? :golfer : :registration
      status = ->(value) { change.call(:patch, "", { wrap => { registration_status: value } }) }

      change.call(*pay, { payment_method: "cash", payment_amount_cents: 6_500, amount_typed: true })
      status.call("cancelled")
      assert_response :success, "#{path} #{i}"
      path == "golfers" ? golfer(email: entry.email) : team_only(8_000, registration_source: "public")

      [0, 6_500].each do |cents|
        change.call(*pay, { correction: true, payment_amount_cents: cents, amount_typed: true })
        assert_response :success, "#{path} #{i}: #{cents}"
        assert_equal ["paid", cents, "cancelled"], entry.reload.values_at(:payment_status, :booked_amount_cents, :registration_status)
      end

      refuse = lambda do
        status.call("confirmed")
        assert_response :unprocessable_entity, "#{path} #{i}: reinstated"
        assert_includes response.body, "already registered"
        if entry.is_a?(Golfer) && entry.registration
          patch "/api/v1/registrations/#{entry.registration.id}", params: { registration: { registration_status: "confirmed" }, seen_updated_at: seen(entry.registration) }, headers: auth_headers, as: :json
          assert_response :unprocessable_entity, "#{path} #{i}: reinstated from its team"
          assert_includes response.body, "already registered"
          assert_predicate entry.registration.reload, :cancelled?
        end
        assert_predicate entry.reload, :cancelled?
      end
      refuse.call

      change.call(:post, "/update_payment_status", { payment_status: "unpaid" })
      assert_response :success, "#{path} #{i}: #{response.body}"
      assert_equal ["unpaid", "cancelled", 0], entry.reload.values_at(:payment_status, :registration_status, :booked_amount_cents)
      refuse.call
    end
  end

  test "a paid comp that says so only in its type is a comp on the other record too" do
    skip if recording?
    [true, false].each do |on_team|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000)
      older, other = on_team ? [entry.registration, entry] : [entry, entry.registration]
      older.update_columns(payment_status: "paid", payment_type: "comp", payment_method: nil)
      post "/api/v1/registrations/#{entry.registration.id}/verify_payment", params: { payment_method: "cash", payment_amount_cents: 8_000, amount_typed: true }, headers: auth_headers, as: :json
      assert_response :success
      assert_equal %w[paid comp], other.reload.values_at(:payment_status, :payment_method)
      assert_equal [1] * 5, comp_counts.values
      assert_equal EVEN.(0), totals.values
    end
  end

  test "a raffle ticket is paid once, and a voided one stays out of the drawing" do
    skip if recording?
    event(fee: FEE, raffle_enabled: true)
    take = ->(ticket) { post "/api/v1/tournaments/#{@event.id}/raffle/tickets/#{ticket.id}/mark_paid", params: { payment_method: "cash" }, headers: auth_headers, as: :json }
    %w[voided paid refunded].each do |status|
      ticket = @event.raffle_tickets.create!(purchaser_name: "Sample Buyer", price_cents: 500, payment_status: "pending")
      ticket.update!(payment_status: status, payment_method: "check")
      before = ticket.reload.attributes
      take.call(ticket)
      assert_equal ["409", "ticket_changed"], [response.code, response.parsed_body["code"]], status
      assert_match status, response.parsed_body["error"]
      assert_equal before, ticket.reload.attributes, status
    end
  end

  # Every way staff can refund or cancel one of the two records.
  REFUNDS = {
    "event page" => ->(t, e) { t.post "#{t.admin_golfers_path(e.id)}/refund", params: { reason: "Sample", seen_updated_at: t.seen(e) }, headers: t.auth_headers, as: :json },
    "mark refunded" => ->(t, e) { t.post "/api/v1/golfers/#{e.id}/mark_refunded", params: { reason: "Sample", seen_updated_at: t.seen(e) }, headers: t.auth_headers, as: :json },
    "team refund" => ->(t, e) { t.post "/api/v1/registrations/#{e.registration.id}/refund", params: { reason: "Sample", seen_updated_at: t.seen(e.registration) }, headers: t.auth_headers, as: :json }
  }.freeze
  CANCELS = {
    "event page" => ->(t, e) { t.post "#{t.admin_golfers_path(e.id)}/cancel", params: { reason: "Sample" }, headers: t.auth_headers, as: :json },
    "golfer cancel" => ->(t, e) { t.post "/api/v1/golfers/#{e.id}/cancel", params: { reason: "Sample" }, headers: t.auth_headers, as: :json },
    "team cancel" => ->(t, e) { t.post "/api/v1/registrations/#{e.registration.id}/cancel", params: { reason: "Sample", seen_updated_at: t.seen(e.registration) }, headers: t.auth_headers, as: :json },
    "golfer edit" => ->(t, e) { t.patch "/api/v1/golfers/#{e.id}", params: { golfer: { registration_status: "cancelled" }, seen_updated_at: t.seen(e) }, headers: t.auth_headers, as: :json },
    "team edit" => ->(t, e) { t.patch "/api/v1/registrations/#{e.registration.id}", params: { registration: { registration_status: "cancelled" }, seen_updated_at: t.seen(e.registration) }, headers: t.auth_headers, as: :json }
  }.freeze

  test "refunding an imported entry on either record refunds and cancels both, and nobody can check it in" do
    skip if recording?
    REFUNDS.each do |door, request|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000)
      mark_paid(entry, "cash")
      place(entry)
      request.call(self, Golfer.find(entry.id))
      assert_response :success, "#{door}: #{response.body.first(200)}"
      assert_out(entry, "refunded", door)
      refunds = [entry, entry.registration].map { |record| record.values_at(:refund_amount_cents, :refund_reason, :refunded_by_id) }
      assert_equal [[8_000, "Sample", users(:super_admin).id]] * 2, refunds, door
      assert_equal [nil] * 2, [entry, entry.registration].map(&:group_id), door
    end
  end

  test "cancelling an imported entry on either record cancels both, and putting it back does too" do
    skip if recording?
    CANCELS.to_a.product([true, false]).each do |(door, request), paid|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000)
      mark_paid(entry, "cash") if paid
      place(entry)
      request.call(self, Golfer.find(entry.id))
      assert_response :success, "#{door}: #{response.body.first(200)}"
      assert_out(entry, paid ? "paid" : "unpaid", door)

      one, other = door.start_with?("team") ? [entry.registration, entry] : [entry, entry.registration]
      assert_nil other.group_id, door
      path = one.is_a?(Golfer) ? "golfers" : "registrations"
      patch "/api/v1/#{path}/#{one.id}", params: { path.singularize => { registration_status: "confirmed" }, seen_updated_at: seen(one) }, headers: auth_headers, as: :json
      assert_response :success, "#{door}: #{response.body.first(200)}"
      assert_equal ["confirmed"] * 2, [entry.reload, entry.registration.reload].map(&:registration_status), door
    end
  end

  test "bringing a refunded imported entry back to paid does the same to both" do
    skip if recording?
    event(fee: FEE)
    entry = imported(8_000, team: 8_000)
    mark_paid(entry, "cash")
    REFUNDS["event page"].call(self, entry)
    patch "/api/v1/golfers/#{entry.id}", params: { golfer: { payment_status: "paid", registration_status: "confirmed" }, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
    assert_response :success
    assert_equal [["paid", 8_000]] * 2, both(entry)
    assert_equal ["confirmed"] * 2, [entry, entry.registration].map(&:registration_status)
  end

  # The buttons on the event page. A sign-up team has the same two as a golfer.
  LEAVERS = {
    "golfer" => ->(t) { t.golfer(payment_amount_cents: 20_000) },
    "sign-up team" => ->(t) { t.team_only(20_000) },
    "imported pair" => ->(t) { t.imported(20_000, team: 20_000) }
  }.freeze

  test "a paid entry can be cancelled and then refunded, or refunded at once, and every report agrees after each step" do
    skip if recording?
    LEAVERS.to_a.product([%w[cancel refund], %w[refund]]).each do |(kind, build), steps|
      event(fee: FEE)
      staying = golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: 1_000)
      entry = build.call(self)
      mark_paid_by_hand(entry)
      assert_equal EVEN.(21_000), totals.values, kind

      steps.each do |step|
        travel 1.day
        leave(entry.reload, step)
        assert_response :success, "#{kind}, #{step}: #{response.body.first(200)}"
        refunded = step == "refund"
        name = "#{kind}, #{steps.join(' then ')}, after the #{step}"
        assert_equal ["cancelled", refunded ? "refunded" : "paid"], entry.reload.values_at(:registration_status, :payment_status), name
        # The settlement keeps what came in, and shows what went back beside it.
        totals => { settlement:, **others }
        assert_equal [refunded ? 1_000 : 21_000] * 4, others.values, name
        direct = Settlements::Calculator.call(@event.reload).breakdown_json.dig("direct_collected", "registrations")
        assert_equal [21_000, refunded ? 20_000 : 0], [settlement, direct["refund_cents"]], name
        assert_equal [staying.id], on_the_check_in_desk, name
        next unless refunded

        assert_equal [20_000, users(:super_admin).id, Time.current.to_date], [entry.refund_amount_cents, entry.refunded_by_id, entry.refunded_at.to_date], name
      end
      before = entry.reload.attributes
      %w[cancel refund].each do |again|
        leave(entry, again)
        assert_response :unprocessable_entity, "#{kind}: #{again} twice"
      end
      assert_equal before, entry.reload.attributes, kind
    end
  end

  test "an entry that changed since the page was opened is neither cancelled nor refunded" do
    skip if recording?
    LEAVERS.to_a.product([true, false]).each do |(kind, build), paid|
      event(fee: FEE)
      entry = build.call(self)
      mark_paid_by_hand(entry) if paid
      page = seen(entry)
      travel 1.minute
      entry.reload.update!(company: "Sample Company")
      before = entry.reload.attributes
      [("refund" if paid), "cancel"].compact.each do |step|
        leave(entry, step, page)
        assert_equal ["409", "page_outdated"], [response.code, response.parsed_body["code"]], "#{kind}, #{step}"
        assert_match "Reload the page", response.parsed_body["error"]
        assert_equal before, entry.reload.attributes, "#{kind}, #{step}"
      end
      leave(entry, "cancel")
      assert_response :success, kind
    end
  end

  test "only an organization admin of the same organization can cancel or refund a team" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000)
    mark_paid_by_hand(team)
    before = team.reload.attributes
    elsewhere = Organization.create!(name: "Other Club", slug: "other-club-#{SecureRandom.hex(4)}")
    [[elsewhere, "org_admin"], [@org, "coordinator"], [@org, "checkin_volunteer"]].each do |org, role|
      person = User.create!(email: "staff-#{SecureRandom.hex(4)}@example.test", name: "Sample Staff", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
      org.add_member(person, role: role)
      %w[cancel refund].each do |step|
        leave(team, step, headers: { "Authorization" => "Bearer test_token_#{person.id}" })
        assert_includes [403, 404], response.status, "#{role} of #{org.name}: #{step}"
        assert_equal before, team.reload.attributes, "#{role} of #{org.name}: #{step}"
      end
    end
  end

  test "a team that signed up to pay by card and paid cash is refunded by hand, and a card payment is not" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000, payment_type: "stripe")
    mark_paid_by_hand(team)
    leave(team, "refund")
    assert_response :success, response.body.first(200)
    assert_equal ["refunded", 20_000], team.reload.values_at(:payment_status, :refund_amount_cents)

    card = team_only(20_000, payment_status: "paid", stripe_payment_intent_id: "pi_sample")
    before = card.reload.attributes
    leave(card, "refund")
    assert_response :unprocessable_entity
    assert_match "Stripe", response.parsed_body["error"]
    assert_equal before, card.reload.attributes
    get admin_event_path, headers: auth_headers
    assert_equal({ team.id => false, card.id => true }, response.parsed_body["teams"].to_h { |row| row.values_at("id", "card_charged") })
  end

  test "a team with any sign of a card payment is never refunded by hand, and one that only opened the card page is" do
    skip if recording?
    event(fee: FEE)
    paid = { payment_status: "paid", payment_type: "stripe" }
    attempt = lambda do |team, **attributes|
      PaymentAttempt.create!(organization: @org, tournament: @event, registration: team, kind: "stripe", amount_cents: 20_000, **attributes)
      team
    end
    second = { status: "paid", paid_amount_cents: 20_000, payment_intent_id: "pi_second", review_reason: "second_payment" }
    by_card = {
      "a payment number, whatever its type says" => team_only(20_000, payment_status: "paid", stripe_payment_intent_id: "pi_sample"),
      "card digits" => team_only(20_000, **paid, stripe_card_last4: "4242"),
      "only the card's brand" => team_only(20_000, **paid, stripe_card_brand: "visa"),
      "saved as paid through Stripe" => team_only(20_000, **paid, payment_method: "stripe"),
      "a card payment beside the cash" => attempt.(team_only(20_000, **paid, payment_method: "cash"), **second),
      "that payment given back in part" => attempt.(team_only(20_000, **paid, payment_method: "cash"), **second, refunded_cents: 5_000)
    }
    pair = imported(20_000, team: 20_000)
    [pair, pair.registration].each { |record| record.update_columns(payment_status: "paid", payment_method: "cash") }
    pair.registration.update_columns(stripe_payment_intent_id: "pi_pair")
    branded = imported(20_000, team: 20_000)
    [branded, branded.registration].each { |record| record.update_columns(payment_status: "paid", payment_method: "cash") }
    branded.update_columns(stripe_card_brand: "visa")
    by_card.merge("the team of an imported golfer" => pair, "an imported golfer's team" => pair.registration,
                  "a golfer with only the brand" => branded, "the team of that golfer" => branded.registration).each do |name, entry|
      before = entry.reload.attributes
      doors = [-> { leave(entry, "refund") }]
      doors << -> { post "/api/v1/golfers/#{entry.id}/mark_refunded", params: { seen_updated_at: seen(entry) }, headers: auth_headers, as: :json } if entry.is_a?(Golfer)
      doors.each do |door|
        door.call
        assert_response :unprocessable_entity, name
        assert_match "Refund it in Stripe", response.parsed_body["error"], name
        assert_equal before, entry.reload.attributes, name
      end
    end

    by_hand = {
      "a card page left open until it closed" => attempt.(team_only(20_000, **paid, payment_method: "cash", stripe_checkout_session_id: "cs_left"),
                                                          status: "closed", checkout_session_id: "cs_left"),
      "a second payment given back in full" => attempt.(team_only(20_000, **paid, payment_method: "cash"), **second, refunded_cents: 20_000)
    }
    get admin_event_path, headers: auth_headers
    rows = response.parsed_body["teams"].to_h { |row| row.values_at("id", "card_charged") }
    assert_equal by_card.values.to_h { |team| [team.id, true] }.merge(by_hand.values.to_h { |team| [team.id, false] }), rows
    by_hand.each do |name, team|
      leave(team, "refund")
      assert_response :success, "#{name}: #{response.body.first(200)}"
      assert_equal ["refunded", 20_000], team.reload.values_at(:payment_status, :refund_amount_cents), name
    end
  end

  test "a golfer without a team follows the same card rule, on the page and in the API" do
    skip if recording?
    event(fee: FEE)
    paid = { payment_amount_cents: 20_000, payment_status: "paid", payment_type: "stripe" }
    attempt = lambda do |entry, **attributes|
      PaymentAttempt.create!(organization: @org, tournament: @event, golfer: entry, kind: "stripe", amount_cents: 20_000, **attributes)
      entry
    end
    second = { status: "paid", paid_amount_cents: 20_000, payment_intent_id: "pi_second", review_reason: "second_payment" }
    by_card = {
      "only the card's brand" => golfer(**paid, stripe_card_brand: "visa"),
      "card digits" => golfer(**paid, stripe_card_last4: "4242"),
      "saved as paid through Stripe" => golfer(**paid, payment_method: "stripe"),
      "a card payment beside the cash" => attempt.(golfer(**paid, payment_method: "cash"), **second)
    }
    by_hand = {
      "cash, after opening the card page and leaving" => attempt.(golfer(**paid, payment_method: "cash", stripe_checkout_session_id: "cs_left"), status: "closed", checkout_session_id: "cs_left"),
      "cash, beside a card payment given back in full" => attempt.(golfer(**paid, payment_method: "cash"), **second, refunded_cents: 20_000)
    }
    get admin_event_path, headers: auth_headers
    rows = response.parsed_body["golfers"].to_h { |row| [row["id"], row.values_at("card_charged", "card_refundable")] }
    assert_equal by_card.values.to_h { |entry| [entry.id, [true, false]] }.merge(by_hand.values.to_h { |entry| [entry.id, [false, false]] }), rows
    by_card.each do |name, entry|
      before = entry.reload.attributes
      [refund_path(entry), "/api/v1/golfers/#{entry.id}/mark_refunded"].each do |path|
        post path, params: { seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
        assert_response :unprocessable_entity, name
        assert_match "Refund it in Stripe", response.parsed_body["error"], name
        assert_equal before, entry.reload.attributes, name
      end
    end
    by_hand.each do |name, entry|
      leave(entry, "refund")
      assert_response :success, "#{name}: #{response.body.first(200)}"
      assert_equal ["refunded", 20_000], entry.reload.values_at(:payment_status, :refund_amount_cents), name
    end
  end

  test "each email says what happened that time, however late it is sent" do
    skip if recording?
    refunds = {
      "event page" => ->(entry) { leave(entry, "refund") },
      "mark refunded" => ->(entry) { post "/api/v1/golfers/#{entry.id}/mark_refunded", params: { seen_updated_at: seen(entry) }, headers: auth_headers, as: :json }
    }
    refunds.each do |name, refund|
      travel_to Time.utc(2027, 1, 5, 2)
      event(fee: FEE)
      entry = golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: 20_000)
      Payments::StripeReconciler.apply_admin_refund!(record: entry, amount_cents: 5_000, admin: users(:super_admin), reason: "One player left")
      clear_enqueued_jobs
      travel_to Time.utc(2027, 1, 9, 2)
      leave(entry, "cancel")
      assert_response :success
      travel_to Time.utc(2027, 1, 10, 2)
      refund.call(entry)
      assert_response :success, response.body.first(200)
      cancelled, receipt = emails_sent_on(Time.utc(2027, 1, 12, 2))
      assert_equal ["January 09, 2027"], cancelled.scan(/January \d\d, 2027/), name
      assert_equal [["January 10, 2027"], ["$150.00"]], [receipt.scan(/January \d\d, 2027/), receipt.scan(/\$[\d.]+/)], name
      assert_equal [20_000, Time.utc(2027, 1, 5, 2)], entry.reload.values_at(:refund_amount_cents, :refunded_at), name
      log = ActivityLog.where(target_type: "Golfer", target_id: entry.id, action: "golfer_refunded").order(:id).last
      assert_equal "Marked Sample Player as refunded (manual) - $150.00 (total refunded: $200.00)", log.details, name
      assert_equal [15_000, 20_000], log.metadata.values_at("amount_cents", "cumulative_refund_cents"), name

      # An email the old release queued names only the golfer. It says what the entry says.
      old = GolferMailer.refund_confirmation_email(entry).body.decoded
      assert_equal [["January 05, 2027"], ["$200.00"]], [old.scan(/January \d\d, 2027/), old.scan(/\$[\d.]+/)]
    end
  end

  test "the receipt for a card refund says what Stripe gave back that time" do
    skip if recording?
    travel_to Time.utc(2027, 1, 5, 2)
    event(fee: FEE)
    entry = golfer(payment_amount_cents: 20_000, payment_status: "paid", payment_type: "stripe", payment_method: "stripe", stripe_payment_intent_id: "pi_sample")
    Payments::StripeReconciler.apply_admin_refund!(record: entry, amount_cents: 5_000, admin: users(:super_admin), refund_id: "re_first")
    clear_enqueued_jobs
    @org.organization_payment_config.update!(payment_mode: "platform_collect", processor_provider: "stripe")
    travel_to Time.utc(2027, 1, 10, 2)
    asking_stripe(configured: true) { leave(entry, "refund") }
    assert_response :success, response.body.first(200)
    receipt = emails_sent_on(Time.utc(2027, 1, 12, 2)).sole
    assert_equal [["January 10, 2027"], ["$150.00"]], [receipt.scan(/January \d\d, 2027/), receipt.scan(/\$[\d.]+/)]
  end

  test "a refund from a page that shows another payment never reaches Stripe" do
    skip if recording?
    kinds = { "team" => -> { team_only(20_000) }, "golfer" => -> { golfer(payment_amount_cents: 20_000) }, "imported golfer" => -> { imported(20_000, team: 20_000) } }
    kinds.each do |kind, build|
      event(fee: FEE)
      entry = build.call
      mark_paid_by_hand(entry)
      page = seen(entry)
      travel 1.minute
      # Someone undid the cash payment, and then the card payment came in.
      card = { payment_type: "stripe", payment_method: "stripe", stripe_payment_intent_id: "test_sample", payment_amount_cents: 30_000, updated_at: Time.current }
      [entry, (entry.registration if entry.is_a?(Golfer))].compact.each { |record| record.reload.update_columns(card) }
      before = entry.reload.attributes
      asked = asking_stripe do
        [{ by_hand: true, seen_updated_at: page }, { seen_updated_at: page }, { by_hand: true }, {}].each do |sent|
          post refund_path(entry), params: sent, headers: auth_headers, as: :json
          assert_equal ["409", "page_outdated"], [response.code, response.parsed_body["code"]], "#{kind} #{sent}"
          assert_match "Reload the page", response.parsed_body["error"]
          assert_equal before, entry.reload.attributes, "#{kind} #{sent}"
        end
      end
      assert_equal 0, asked, kind
    end
  end

  test "a team's Refund button gives money back by hand only, and a request that means the card says so by leaving that out" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000, payment_type: "stripe", payment_method: "stripe", payment_status: "paid", stripe_payment_intent_id: "test_sample")
    before = team.reload.attributes
    asked = asking_stripe { post refund_path(team), params: { by_hand: true, seen_updated_at: seen(team) }, headers: auth_headers, as: :json }
    assert_response :unprocessable_entity
    assert_match "Refund it in Stripe", response.parsed_body["error"]
    assert_equal [0, before], [asked, team.reload.attributes]

    asked = asking_stripe { post refund_path(team), params: { seen_updated_at: seen(team) }, headers: auth_headers, as: :json }
    assert_response :success, response.body.first(200)
    assert_equal [1, "refunded", 20_000], [asked, *team.reload.values_at(:payment_status, :refund_amount_cents)]
  end

  LEFT = %i[refunded_at refund_reason refunded_by_id].freeze

  test "cancelling after a part refund keeps the refund's day, reason and person" do
    skip if recording?
    LEAVERS.each do |kind, build|
      event(fee: FEE)
      entry = build.call(self)
      mark_paid_by_hand(entry)
      Payments::StripeReconciler.apply_admin_refund!(record: entry.reload, amount_cents: 5_000, admin: users(:user_one), reason: "One player left")
      records = -> { [entry.reload, (entry.registration if entry.is_a?(Golfer))].compact }
      refund = records.call.map { |record| record.values_at(*LEFT) }
      assert_equal [["One player left", users(:user_one).id]], refund.map { |left| left.drop(1) }.uniq, kind
      travel 1.day
      post leave_path(entry, "cancel"), params: { reason: "Sample rain", seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
      assert_response :success, response.body.first(200)
      assert_equal refund, records.call.map { |record| record.values_at(*LEFT) }, kind
      assert_equal [["cancelled", "paid", 5_000]], records.call.map { |record| record.values_at(:registration_status, :payment_status, :refund_amount_cents) }.uniq, kind
      # The day and the reason of the cancellation are in the activity log.
      log = ActivityLog.where(target_type: entry.class.name, target_id: entry.id).last
      assert_equal [Time.current.to_date, "Sample rain"], [log.created_at.to_date, log.metadata["reason"]], kind

      travel 1.day
      leave(entry, "refund")
      assert_response :success, response.body.first(200)
      assert_equal [["refunded", 20_000]], records.call.map { |record| record.values_at(:payment_status, :refund_amount_cents) }.uniq, kind
      assert_equal refund.map(&:first), records.call.map(&:refunded_at), "#{kind}: the first refund's day"
      assert_equal ["One player left"], records.call.map(&:refund_reason).uniq, kind
    end
  end

  test "a cancelled golfer's email gives the day of the cancellation, not of an earlier part refund" do
    skip if recording?
    event(fee: FEE)
    entry = golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: 20_000)
    travel_to Time.utc(2027, 1, 5, 2)
    Payments::StripeReconciler.apply_admin_refund!(record: entry, amount_cents: 5_000, admin: users(:super_admin))
    travel_to Time.utc(2027, 1, 9, 2)
    entry.cancel!
    body = GolferMailer.cancellation_email(entry.reload).body.decoded
    assert_includes body, "January 09, 2027"
    assert_not_includes body, "January 05, 2027"
  end

  # A correction to less than was given back made the next refund a negative one, with a receipt for it.
  test "an amount paid is never corrected to less than was already given back" do
    skip if recording?
    LEAVERS.each do |kind, build|
      event(fee: FEE)
      entry = build.call(self)
      mark_paid_by_hand(entry)
      Payments::StripeReconciler.apply_admin_refund!(record: entry.reload, amount_cents: 5_000, admin: users(:super_admin))
      records = -> { [entry.reload, (entry.registration if entry.is_a?(Golfer))].compact }
      # From the golfer's row, from the team's, and from the team's edit form.
      doors = records.call.flat_map do |record|
        next [->(cents) { correct(record, cents) }] if record.is_a?(Golfer)

        [->(cents) { correct_team(record, cents) },
         ->(cents) { patch "/api/v1/registrations/#{record.id}", params: { registration: { payment_amount_cents: cents }, correction: true, seen_updated_at: seen(record) }, headers: auth_headers, as: :json }]
      end
      before = records.call.map(&:attributes)
      doors.each do |door|
        [0, 2_000, 4_999].each do |cents|
          assert_no_difference(-> { ActivityLog.count }, kind) { door.call(cents) }
          assert_equal ["422", "$50.00 was already given back, so the amount paid can't be less than that."], [response.code, response.parsed_body["error"]], kind
        end
      end
      assert_equal before, records.call.map(&:attributes), kind

      # What was given back is all of it: nothing is left to refund, and the entry can still be cancelled.
      doors.first.call(5_000)
      assert_response :success, kind
      assert_equal [5_000], records.call.map(&:payment_amount_cents).uniq, kind
      before = records.call.map(&:attributes)
      clear_enqueued_jobs
      leave(entry, "refund")
      assert_response :unprocessable_entity, kind
      assert_equal before, records.call.map(&:attributes), kind
      assert_no_enqueued_jobs
      leave(entry, "cancel")
      assert_response :success, kind
    end
  end

  test "a refund by hand gives back more than was given before, and no more than was paid" do
    skip if recording?
    event(fee: FEE)
    [->(entry) { refund_path(entry) }, ->(entry) { "/api/v1/golfers/#{entry.id}/mark_refunded" }].each do |path|
      entry = golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: 20_000)
      Payments::StripeReconciler.apply_admin_refund!(record: entry, amount_cents: 5_000, admin: users(:super_admin))
      group = @event.groups.create!(group_number: @event.groups.count + 1, hole_number: 1)
      entry.update!(group: group, position: 1)
      clear_enqueued_jobs
      before = entry.reload.attributes
      give = ->(total) { post path.call(entry), params: { seen_updated_at: seen(entry), refund_amount_cents: total }, headers: auth_headers, as: :json }
      [-1, 0, 2_000, 5_000, 20_001, 90_000, "50.00", "all"].each do |total|
        assert_no_difference(-> { ActivityLog.count }, total) { give.call(total) }
        assert_equal ["422", "invalid_amount"], [response.code, response.parsed_body["code"]], total
        assert_equal before, entry.reload.attributes, total
        assert_no_enqueued_jobs
      end
      give.call(12_500)
      assert_response :success
      assert_equal ["refunded", 12_500, nil], entry.reload.values_at(:payment_status, :refund_amount_cents, :group_id)
      assert_includes emails_sent_on(Time.current).sole, "$75.00"
    end
  end

  test "an entry that paid nothing is cancelled, not refunded" do
    skip if recording?
    event(fee: FEE)
    [->(entry) { refund_path(entry) }, ->(entry) { "/api/v1/golfers/#{entry.id}/mark_refunded" }].each do |path|
      entry = golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: 0)
      post path.call(entry), params: { seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
      assert_equal ["422", "Nothing was paid for this entry, so there is no money to give back. Cancel it instead."], [response.code, response.parsed_body["error"]]
      leave(entry, "cancel")
      assert_response :success
    end
  end

  test "a refund after a cancellation has its own day, by hand or from Stripe" do
    skip if recording?
    LEAVERS.to_a.product(%w[hand Stripe]).each do |(kind, build), way|
      event(fee: FEE)
      entry = build.call(self)
      mark_paid_by_hand(entry)
      records = -> { [entry.reload, (entry.registration if entry.is_a?(Golfer))].compact }
      intent = "pi_#{SecureRandom.hex(4)}"
      records.call.each { |record| record.update_columns(payment_type: "stripe", payment_method: "stripe", stripe_payment_intent_id: intent) } if way == "Stripe"
      post leave_path(entry, "cancel"), params: { reason: "Sample rain", seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
      assert_response :success, response.body.first(200)
      travel 2.days
      if way == "hand"
        leave(entry, "refund")
        assert_response :success, response.body.first(200)
      else
        Payments::StripeReconciler.reconcile_charge_refunded({ payment_intent: intent, amount: 20_000, amount_refunded: 20_000, metadata: { organization_id: @org.id.to_s } }, scope_organization_id: @org.id)
      end
      name = "#{kind}, #{way}"
      assert_equal [["cancelled", "refunded", 20_000]], records.call.map { |record| record.values_at(:registration_status, :payment_status, :refund_amount_cents) }.uniq, name
      assert_equal [Time.current.to_date], records.call.map { |record| record.refunded_at.to_date }.uniq, name
      # Whoever cancelled the entry didn't give the money back in Stripe.
      assert_equal [way == "hand" ? users(:super_admin).id : nil], records.call.map(&:refunded_by_id).uniq, name
    end
  end

  test "the event page says how much was given back, and which golfers can get the rest" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000)
    mark_paid_by_hand(team)
    post refund_path(team), params: { by_hand: true, amount_cents: 5_000, seen_updated_at: seen(team) }, headers: auth_headers, as: :json
    assert_response :success, response.body.first(200)
    card = { payment_status: "paid", payment_type: "stripe", payment_method: "stripe" }
    alone = golfer(payment_amount_cents: 20_000, **card, stripe_payment_intent_id: "pi_alone")
    cash = golfer(payment_amount_cents: 20_000, payment_status: "paid", payment_method: "cash", refund_amount_cents: 4_000)
    # Only the team has the card. The API refuses this refund, so the page can't offer it.
    pair = imported(20_000, team: 20_000)
    [pair, pair.registration].each { |record| record.update_columns(payment_status: "paid", payment_method: "cash") }
    pair.registration.update_columns(stripe_card_last4: "4242")

    get admin_event_path, headers: auth_headers
    assert_equal [20_000, 5_000], response.parsed_body["teams"].sole.values_at("booked_amount_cents", "refund_amount_cents")
    rows = response.parsed_body["golfers"].to_h { |row| [row["id"], row.values_at("card_charged", "card_refundable", "refund_amount_cents")] }
    assert_equal({ alone.id => [true, true, nil], cash.id => [false, false, 4_000], pair.id => [true, false, nil] }, rows)
    leave(pair, "refund")
    assert_response :unprocessable_entity

    desk = User.create!(email: "desk-#{SecureRandom.hex(4)}@example.test", name: "Sample Desk", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
    @org.add_member(desk, role: "checkin_volunteer")
    get admin_event_path, headers: { "Authorization" => "Bearer test_token_#{desk.id}" }
    assert_response :success
    assert_empty response.parsed_body.values_at("teams", "golfers").flatten.select { |row| row.key?("refund_amount_cents") }
  end

  test "after the event's categories changed, a team can still be refunded, cancelled or set to unpaid" do
    skip if recording?
    event(fee: FEE)
    teams = Array.new(4) { team_only(20_000, team_category: "Male") }
    teams.first(3).each { |team| mark_paid_by_hand(team) }
    by_hand, in_part, undone, by_card = teams
    by_card.update_columns(payment_status: "paid", payment_type: "stripe", payment_method: "stripe", stripe_payment_intent_id: "pi_sample")
    @event.update!(config: (@event.config || {}).merge("team_categories" => ["Open"]))

    leave(by_hand.reload, "refund")
    assert_response :success, response.body.first(200)
    post "/api/v1/registrations/#{in_part.id}/refund", params: { seen_updated_at: seen(in_part.reload), amount_cents: 5_000 }, headers: auth_headers, as: :json
    assert_response :success, response.body.first(200)
    patch "/api/v1/registrations/#{undone.id}", params: { registration: { payment_status: "unpaid" }, seen_updated_at: seen(undone.reload) }, headers: auth_headers, as: :json
    assert_response :success, response.body.first(200)
    # What Stripe answered is saved, so the team isn't left as paid after its money went back.
    Payments::StripeReconciler.apply_admin_refund!(record: by_card.reload, amount_cents: 20_000, admin: users(:super_admin), refund_id: "re_sample", refund_status: "succeeded")
    assert_equal [%w[cancelled refunded], %w[confirmed paid], %w[confirmed unpaid], %w[cancelled refunded]],
                 teams.map { |team| team.reload.values_at(:registration_status, :payment_status) }
    leave(undone, "cancel")
    assert_response :success, response.body.first(200)

    # The rule still holds for a new team, and for one whose category is changed.
    assert_match "must be one of: Open", assert_raises(ActiveRecord::RecordInvalid) { team_only(20_000, team_category: "Male") }.message
    assert_not in_part.update(team_category: "Female")
    assert in_part.reload.update(team_category: "Open")
  end

  test "a team is cancelled even when it no longer fits the event's rules, and frees its place" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000)
    # Saved before emails were checked, for example.
    team.update_columns(group_id: @event.groups.create!(group_number: 1).id, contact_email: "no email")
    assert_not_predicate team.reload, :valid?
    leave(team, "cancel")
    assert_response :success, response.body.first(200)
    assert_equal ["cancelled", nil, users(:super_admin).id], team.reload.values_at(:registration_status, :group_id, :refunded_by_id)
    assert_equal "registration_cancelled", ActivityLog.where(target_type: "Registration", target_id: team.id).last.action
  end

  def leave(entry, step, page = seen(entry), headers: auth_headers)
    post leave_path(entry, step), params: { seen_updated_at: page }, headers: headers, as: :json
  end

  def leave_path(entry, step) = "#{entry.is_a?(Golfer) ? admin_golfers_path(entry.id) : "/api/v1/registrations/#{entry.id}"}/#{step}"

  def refund_path(entry) = leave_path(entry, "refund")

  # The queued emails, sent on another day than they were queued.
  def emails_sent_on(day)
    travel_to day
    ActionMailer::Base.deliveries.clear
    perform_enqueued_jobs
    ActionMailer::Base.deliveries.map { |mail| mail.body.decoded }
  end

  # How often the block got as far as Stripe. Nothing is ever sent.
  def asking_stripe(configured: false)
    asked = 0
    original = Payments::Resolver.method(:for)
    stand_in = Object.new
    stand_in.define_singleton_method(:test_mode?) { true }
    stand_in.define_singleton_method(:configured?) { configured }
    stand_in.define_singleton_method(:create_refund) { |amount: nil, **| Struct.new(:id, :amount, :status).new("re_sample", amount, "succeeded") }
    stand_in.define_singleton_method(:account_origin) { nil }
    Payments::Resolver.define_singleton_method(:for) { |*, **| (asked += 1) && stand_in }
    yield
    asked
  ensure
    Payments::Resolver.define_singleton_method(:for, original)
  end

  def mark_paid_by_hand(entry)
    post "/api/v1/#{entry.class.table_name}/#{entry.id}/verify_payment", params: { payment_method: "cash" }, headers: auth_headers, as: :json
    assert_response :success
  end

  def on_the_check_in_desk
    get "/api/v1/golfers", params: { tournament_id: @event.id, per_page: 100 }, headers: auth_headers
    golfers = response.parsed_body["golfers"].reject { |row| row["registration_status"] == "cancelled" }
    get "/api/v1/tournaments/#{@event.id}/registrations", headers: auth_headers
    teams = response.parsed_body["registrations"].reject { |row| row["registration_status"] == "cancelled" || row["golfer_id"] }
    (golfers + teams).map { |row| row["id"] }
  end

  def place(entry)
    group = @event.groups.create!(group_number: 1)
    entry.registration.update_columns(group_id: group.id)
    entry.update_columns(group_id: group.id, position: 1)
  end

  def assert_out(entry, payment, door)
    pair = [entry.reload, entry.registration.reload]
    assert_equal [["cancelled", payment]] * 2, pair.map { |record| record.values_at(:registration_status, :payment_status) }, door
    post "/api/v1/team_members/#{entry.registration.team_members.first.id}/check_in", headers: auth_headers, as: :json
    assert_response :unprocessable_entity, "#{door}: checked in"
  end

  test "correcting an amount needs finance access, whatever page it comes from" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000, payment_status: "paid", payment_method: "cash")
    entry = golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: 20_000)
    %w[raffle_volunteer checkin_volunteer].each do |role|
      helper = User.create!(email: "helper-#{SecureRandom.hex(4)}@example.test", name: "Sample Helper", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
      @org.add_member(helper, role: role)
      who = { "Authorization" => "Bearer test_token_#{helper.id}" }
      sent = { correction: true, payment_method: "cash", payment_amount_cents: 1_000, amount_typed: true }
      [[team, :post, "/api/v1/registrations/#{team.id}/verify_payment", {}],
       [team, :patch, "/api/v1/registrations/#{team.id}", { registration: { payment_amount_cents: 1_000 } }],
       [entry, :patch, "/api/v1/golfers/#{entry.id}/mark_paid", {}]].each do |record, verb, path, more|
        send(verb, path, params: { **sent, seen_updated_at: seen(record), **more }, headers: who, as: :json)
        assert_response :forbidden, "#{role} #{path}"
        assert_equal 20_000, record.reload.payment_amount_cents, "#{role} #{path}"
      end
    end
  end

  test "staff without finance access see no processor reference, on an entry or in the activity log" do
    skip if recording?
    event(fee: FEE)
    entry = golfer(payment_status: "refunded", payment_amount_cents: 20_000, stripe_payment_intent_id: "pi_sample", stripe_refund_id: "re_sample")
    team = team_only(20_000, payment_status: "paid", stripe_account_origin: "client_processor:acct_sample")
    ActivityLog.log(admin: nil, action: "payment_needs_review", target: entry, tournament: @event, details: "Sample refund re_sample1 of $200.00",
                    metadata: { payment_attempt_id: 5, payment_intent_id: "pi_sample", refund_id: "re_sample", dispute_id: "dp_sample", source: "admin", note: "see ch_sample1" })
    helper = User.create!(email: "helper-#{SecureRandom.hex(4)}@example.test", name: "Sample Helper", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
    membership = @org.add_member(helper, role: "checkin_volunteer")
    membership = @org.organization_memberships.find_by!(user: helper) unless membership.is_a?(OrganizationMembership)
    membership.update!(permissions: { "manage_golfers" => true })
    Current.reset
    Current.user = helper
    seen_by = ->(record, serializer) { serializer.new(record).as_json.to_json }
    [[entry, GolferSerializer], [team, RegistrationSerializer], [ActivityLog.where(target_type: "Golfer", target_id: entry.id).last, ActivityLogSerializer]].each do |record, serializer|
      shown = seen_by.(record, serializer)
      assert_no_match(/(pi|re|dp|ch|acct)_sample/, shown, serializer.name)
    end
    Current.user = users(:super_admin)
    Current.amount_views = nil
    assert_match "re_sample", seen_by.(entry, GolferSerializer)
    assert_match "pi_sample", seen_by.(ActivityLog.where(target_type: "Golfer", target_id: entry.id).last, ActivityLogSerializer)
  ensure
    Current.reset
  end

  test "an edit can't change the amount of a paid entry, and a card payment's amount never changes by hand" do
    skip if recording?
    event(fee: FEE)
    team = team_only(20_000, payment_status: "paid")
    linked = imported(20_000, team: 20_000, payment_status: "paid")
    page = ->(id) { seen(Registration.find(id)) }
    edit = ->(id, cents) { patch "/api/v1/registrations/#{id}", params: { registration: { payment_amount_cents: cents }, seen_updated_at: page.(id) }, headers: auth_headers, as: :json }
    correct = ->(id, cents) { post "/api/v1/registrations/#{id}/verify_payment", params: { correction: true, payment_amount_cents: cents, amount_typed: true, seen_updated_at: page.(id) }, headers: auth_headers, as: :json }

    edit.(team.id, 1)
    assert_response :unprocessable_entity
    assert_match "changes only by a correction", response.parsed_body["error"]
    edit.(team.id, nil)
    assert_response :unprocessable_entity
    assert_equal 20_000, team.reload.payment_amount_cents
    edit.(team.id, 20_000)
    assert_response :success, "the same amount is no change"
    correct.(team.id, -5)
    assert_response :unprocessable_entity
    assert_no_enqueued_jobs { correct.(team.id, 19_000) }
    assert_response :success
    assert_equal 19_000, team.reload.payment_amount_cents
    correct.(linked.registration.id, 18_000)
    assert_equal [["paid", 18_000]] * 2, both(linked)

    # The card payment can be on either of the two linked records.
    [team, linked.registration, linked].each do |charged|
      charged.update_columns(stripe_payment_intent_id: "pi_sample")
      registration = charged.is_a?(Golfer) ? charged.registration : charged
      before = registration.reload.payment_amount_cents
      edit.(registration.id, 1)
      assert_response :unprocessable_entity
      correct.(registration.id, 1)
      assert_response :unprocessable_entity
      assert_match "paid by card", response.parsed_body["error"]
      assert_equal before, registration.reload.payment_amount_cents
      charged.update_columns(stripe_payment_intent_id: nil)
    end
    linked.update_columns(stripe_payment_intent_id: "pi_sample")
    patch "/api/v1/golfers/#{linked.id}/mark_paid", params: { correction: true, payment_amount_cents: 1, amount_typed: true, seen_updated_at: seen(linked) }, headers: auth_headers, as: :json
    assert_response :unprocessable_entity
    assert_equal [["paid", 18_000]] * 2, both(linked)
  end

  test "verify_payment books and emails the amount it was sent, or refuses it" do
    skip if recording?
    event(fee: 10_000)
    entry = golfer
    verify = ->(sent) { post "/api/v1/golfers/#{entry.id}/verify_payment", params: { payment_method: "cash", **sent }, headers: auth_headers, as: :json }
    [[{ payment_amount_cents: 8_000 }, :conflict], [{ payment_amount_cents: -1, amount_typed: true }, :unprocessable_entity], [{ shown_amount_cents: 9_000 }, :conflict]].each do |sent, answer|
      assert_no_enqueued_jobs { verify.(sent) }
      assert_response answer, sent.inspect
      assert_equal "unpaid", entry.reload.payment_status
    end
    perform_enqueued_jobs { verify.(payment_amount_cents: 8_000, amount_typed: true) }
    assert_equal ["paid", 8_000], entry.reload.values_at(:payment_status, :payment_amount_cents)
    receipt = ActionMailer::Base.deliveries.last.body.encoded
    assert_match "$80.00", receipt
    assert_no_match(/\$100\.00/, receipt)
  end

  test "raffle tickets asked for at sign-up aren't sold until someone takes the money for them" do
    skip if recording?
    OTHER_DOORS.slice("verify_payment").merge(WINDOWS.slice("mark_paid", "check-in").transform_values { |request| ->(t, g) { request.call(t, g, {}) } }).each do |door, request|
      event(fee: 10_000, raffle_enabled: true, raffle_ticket_price_cents: 500)
      @org.update!(settings: { "features" => { "raffle" => true } })
      entry = golfer(raffle_tickets_requested: 2, registration_status: door == "check-in" ? "waitlist" : "confirmed")
      2.times { request.call(self, entry) } # The second try finds it paid and adds none.
      asked = @event.raffle_tickets.where("price_cents > 0")
      assert_equal [["pending", nil]] * 2, asked.pluck(:payment_status, :purchased_at), door
      assert_empty asked.eligible_for_draw
      assert_equal [10_000, 0, 10_000, 1_000], money_in, door

      post "/api/v1/tournaments/#{@event.id}/raffle/tickets/#{asked.first.id}/mark_paid", params: { payment_method: "cash" }, headers: auth_headers, as: :json
      assert_response :success
      assert_equal [10_000, 500, 10_500, 500], money_in, door
    end
  end

  test "teams from the sign-up form count in every report, once, and an imported team only through its golfer" do
    skip if recording?
    event(fee: FEE)
    paid = team_only(20_000)
    post "/api/v1/registrations/#{paid.id}/verify_payment", params: { payment_method: "cash" }, headers: auth_headers, as: :json
    team_only(21_000)
    team_only(0, payment_type: "sponsor", payment_status: "paid")
    mark_paid(imported(8_000, team: 8_000), "cash")
    mark_paid(golfer, "cash")
    assert_equal EVEN.(20_000 + 8_000 + FEE), totals.values

    get "/api/v1/tournaments/#{@event.id}/payment_report", headers: auth_headers
    report = response.parsed_body
    row = report["registration_payments"].find { |payment| payment["type"] == "team" && payment["id"] == paid.id }
    assert_equal ["Sample Team", "Sample Player", "team@example.test", "paid", 20_000], row.values_at("name", "partner_name", "email", "payment_status", "amount_cents")
    assert_equal [3, 1, 1], report["summary"].values_at("registration_paid_count", "registration_pending_count", "sponsored_registration_count")
    assert_equal 58_000, report["combined_ledger"].sum { |line| line["amount_cents"] }

    get "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}", headers: auth_headers
    page = response.parsed_body
    assert_equal [20_000, 21_000, 0].sort, page["teams"].map { |team| team["payment_amount_cents"] }.sort
    # Three teams, one of them sponsored, and two golfers. The imported golfer's team isn't counted again.
    assert_equal [5, 4, 1], page["stats"].values_at("registered", "paid", "pending_payment")

    get "/api/v1/golfers/stats", params: { tournament_id: @event.id }, headers: auth_headers
    assert_equal [5, 4, 1], response.parsed_body.values_at("total", "paid", "unpaid")

    helper = User.create!(email: "door-#{SecureRandom.hex(4)}@example.test", name: "Door Helper", clerk_id: "clerk_#{SecureRandom.hex(6)}", role: "org_admin")
    @org.add_member(helper, role: "checkin_volunteer")
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}", headers: { "Authorization" => "Bearer test_token_#{helper.id}" }
    rows = response.parsed_body["teams"].index_by { |team| team["id"] }
    assert_nil rows[paid.id]["amount_due_cents"]
    assert_not rows[paid.id].key?("payment_amount_cents")
    assert_not rows[paid.id].key?("booked_amount_cents")
  end

  # Paying the two halves of an imported entry, in either order, is one payment.
  test "an imported golfer paid and then their team, or the team and then the golfer, is paid once, at the first amount" do
    skip if recording?
    pay = {
      golfer: ->(entry, cents) { post "/api/v1/golfers/#{entry.id}/verify_payment", params: { payment_method: "cash", payment_amount_cents: cents, amount_typed: true }, headers: auth_headers, as: :json },
      team: ->(entry, cents) { post "/api/v1/registrations/#{entry.registration.id}/verify_payment", params: { payment_method: "check", payment_amount_cents: cents, amount_typed: true }, headers: auth_headers, as: :json }
    }
    [%i[golfer team], %i[team golfer]].each do |first, second|
      event(fee: FEE)
      entry = imported(8_000, team: 8_000)
      pay[first].(entry, 7_000)
      assert_response :success
      assert_not response.parsed_body["already_paid"]
      paid = [entry.reload, entry.registration.reload].map(&:attributes)
      assert_no_enqueued_jobs { pay[second].(entry, 9_000) }
      assert_response :success
      assert response.parsed_body["already_paid"], "#{first}, then #{second}"
      assert_equal paid, [entry.reload, entry.registration.reload].map(&:attributes), "#{first}, then #{second}"
      assert_equal EVEN.(7_000), totals.values, "#{first}, then #{second}"
    end
  end

  # Leon, Dec 30: a comp counts as an entry, never as money.
  test "a comp is on its own line in every report, never in the money, whether it is a golfer or a team" do
    skip if recording?
    event(fee: FEE)
    mark_paid(golfer, "cash")
    mark_paid(golfer, "comp")
    team = team_only(20_000)
    post "/api/v1/registrations/#{team.id}/verify_payment", params: { payment_method: "comp" }, headers: auth_headers, as: :json
    assert_response :success
    golfer(payment_method: "comp", payment_status: "paid", payment_amount_cents: FEE) # Saved with a price, by an older version.
    team_only(FEE, payment_type: "comp") # Not marked paid, so not a comp yet.
    team_only(4_000, payment_type: "comp", payment_status: "paid", payment_method: "cash") # Paid in the end.
    golfer(payment_type: "sponsor", payment_status: "paid")
    imported(8_000, team: 8_000).then { |entry| mark_paid(entry, "comp") } # One entry, so one comp.
    assert_equal EVEN.(FEE + 4_000), totals.values
    assert_equal [4] * 5, comp_counts.values

    get "/api/v1/tournaments/#{@event.id}/payment_report", headers: auth_headers
    report = response.parsed_body
    assert_equal [2, 4], report["summary"].values_at("registration_paid_count", "registration_comp_count")
    assert_equal [["comp", "Comp", 0]] * 4, report["registration_payments"].select { |row| row["comp"] }.map { |row| row.values_at("payment_method", "payment_method_label", "amount_cents") }
    assert_equal FEE + 4_000, report["combined_ledger"].sum { |line| line["amount_cents"] }
  end

  test "a cancelled comp counts nowhere, one on the waitlist counts everywhere, and none ever shows money given back" do
    skip if recording?
    event(fee: FEE)
    comp = { payment_method: "comp", payment_status: "paid", payment_amount_cents: 0 }
    golfer(**comp)
    golfer(**comp, registration_status: "waitlist")
    team_only(0, payment_method: "comp", payment_status: "paid", registration_status: "waitlist")
    cancelled = [golfer(**comp), team_only(0, payment_method: "comp", payment_status: "paid")]
    assert_equal [5] * 5, comp_counts.values
    cancelled.each { |entry| entry.cancel!(admin: users(:super_admin)) }
    assert_equal [3] * 5, comp_counts.values
    # An older version could refund a comp at its price.
    golfer(payment_method: "comp", payment_status: "refunded", registration_status: "cancelled", payment_amount_cents: FEE, refund_amount_cents: FEE)
    assert_equal [3] * 5, comp_counts.values

    get "/api/v1/tournaments/#{@event.id}/payment_report", headers: auth_headers
    report = response.parsed_body
    assert_equal 0, report["summary"]["refunded_registration_amount_cents"]
    assert_equal [0], report["registration_payments"].select { |row| row["comp"] }.map { |row| row["refund_amount_cents"].to_i }.uniq
  end

  test "a statement says its comps, and a comp added or cancelled later makes it out of date" do
    skip if recording?
    %w[platform_collect offline].each do |mode|
      @org.organization_payment_config.update!(payment_mode: mode, processor_provider: mode == "offline" ? "none" : "stripe")
      event(fee: FEE)
      golfer(payment_status: "paid", payment_method: "cash", payment_amount_cents: FEE)
      digest = -> { Settlements::Calculator.call(Tournament.find(@event.id)).source_digest }
      without = digest.call
      comps = [golfer, team_only(FEE)].map do |entry|
        before = digest.call
        path = entry.is_a?(Golfer) ? "golfers" : "registrations"
        post "/api/v1/#{path}/#{entry.id}/verify_payment", params: { payment_method: "comp" }, headers: auth_headers, as: :json
        assert_response :success
        assert_not_equal before, digest.call, "#{mode}: a new comp"
        entry
      end
      result = Settlements::Calculator.call(Tournament.find(@event.id))
      settlement = TournamentSettlement.new(organization: @org, tournament: @event, version: 1, status: "draft", breakdown_json: result.breakdown_json,
                                            gross_cents: 0, refund_cents: 0, net_cents: 0, processing_fee_cents: 0, platform_fee_cents: 0, adjustment_cents: 0, organizer_proceeds_cents: 0)
      csv = CSV.parse(Settlements::CsvExporter.call(settlement: settlement, line_items: [], payouts: []))
      assert_equal ["Comps (entries, no money)", "2"], csv.find { |line| line.first.to_s.start_with?("Comps") }, mode
      comps.each { |entry| entry.reload.cancel!(admin: users(:super_admin)) }
      assert_equal without, digest.call, "#{mode}: without comps it is as it was"
    end
  end

  test "a statement finalized when comps still counted as money keeps its figures and payouts, and pays no more until a new version" do
    skip if recording?
    @org.organization_payment_config.update!(payment_mode: "platform_collect", processor_provider: "stripe")
    event(fee: FEE)
    golfer(payment_status: "paid", payment_type: "stripe", payment_method: "stripe", stripe_payment_intent_id: "pi_statement", payment_amount_cents: FEE)
    golfer(payment_status: "paid", payment_method: "comp", payment_amount_cents: FEE)
    path = "/api/v1/tournaments/#{@event.id}/settlement"
    send_to = ->(door, **sent) { post "#{path}/#{door}", params: sent, headers: auth_headers, as: :json }
    send_to.call("calculate")
    assert_response :success
    send_to.call("finalize")
    assert_response :success
    send_to.call("payouts", amount_cents: 1_000, provider: "check")
    assert_response :created
    payout = @event.tournament_payouts.sole

    # As the older code saved it: the comp among the money taken by hand, and no word of comps.
    statement = @event.tournament_settlements.sole
    breakdown = statement.breakdown_json.except("comps").deep_merge("direct_collected" => { "cash_cents" => FEE })
    statement.update_columns(breakdown_json: breakdown, source_digest: "saved-by-the-older-code")
    before = statement.reload.attributes

    get path, headers: auth_headers
    assert_response :success
    assert_equal [true, before["organizer_proceeds_cents"], breakdown],
                 response.parsed_body["settlement"].values_at("ledger_changed_since_calculation", "organizer_proceeds_cents", "breakdown")
    send_to.call("payouts", amount_cents: 1_000, provider: "check")
    assert_response :conflict
    assert_match(/new version/, response.parsed_body["error"])

    # A payout recorded before still goes through.
    send_to.call("payouts/#{payout.id}/mark_paid")
    assert_response :success
    assert_equal "paid", payout.reload.status

    send_to.call("calculate")
    assert_response :success
    assert_equal before.except("paid_cents", "payable_cents", "updated_at"), statement.reload.attributes.except("paid_cents", "payable_cents", "updated_at")
    newer = @event.tournament_settlements.find_by!(version: 2)
    assert_equal [1, 1_000], [newer.breakdown_json.dig("comps", "count"), newer.paid_cents]
    send_to.call("finalize")
    assert_response :success
    send_to.call("payouts", amount_cents: 1_000, provider: "check")
    assert_response :created
  end

  test "a comp has no amount to correct or give back, and becomes a payment only through unpaid" do
    skip if recording?
    COMP_ENTRIES.each do |kind, build, path|
      event(fee: FEE)
      entry = build.call(self)
      post "/api/v1/#{path}/#{entry.id}/verify_payment", params: { payment_method: "comp" }, headers: auth_headers, as: :json
      assert_equal ["paid", 0, 20_000], entry.reload.values_at(:payment_status, :payment_amount_cents, :agreed_amount_cents), kind
      before = entry.attributes
      edit = ->(changes) { patch "/api/v1/#{path}/#{entry.id}", params: { path.singularize => changes, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json }
      refund = kind == "team" ? "/api/v1/registrations/#{entry.id}/refund" : "#{admin_golfers_path(entry.id)}/refund"
      {
        "correction" => -> { post "/api/v1/#{path}/#{entry.id}/verify_payment", params: { correction: true, payment_amount_cents: 500, amount_typed: true, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json },
        "refund" => -> { post refund, params: { amount_cents: 500, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json },
        "to cash" => -> { edit.(payment_method: "cash") }
      }.each do |what, request|
        next if what == "correction" && kind == "golfer" # Golfers are corrected in mark_paid, below.

        request.call
        assert_response :unprocessable_entity, "#{kind}: #{what}"
        assert_match(/comp/, response.parsed_body["error"], "#{kind}: #{what}")
        assert_equal before, entry.reload.attributes, "#{kind}: #{what}"
      end
      if kind == "golfer"
        correct(entry, 500)
        assert_response :unprocessable_entity
        assert_equal before, entry.reload.attributes
      end

      edit.(payment_status: "unpaid")
      assert_response :success, kind
      assert_equal ["unpaid", 20_000], [entry.reload.payment_status, entry.amount_due_cents], "#{kind} owes its price again"
      post "/api/v1/#{path}/#{entry.id}/verify_payment", params: { payment_method: "cash", shown_amount_cents: 20_000 }, headers: auth_headers, as: :json
      assert_response :success, kind
      assert_equal EVEN.(20_000), totals.values, kind
      edit.(payment_method: "comp")
      assert_response :unprocessable_entity, "#{kind}: money can't turn into a comp by an edit"
      assert_equal [0] * 5, comp_counts.values, kind
    end
  end
  COMP_ENTRIES = [
    ["golfer", ->(t) { t.golfer(payment_amount_cents: 20_000) }, "golfers"],
    ["team", ->(t) { t.team_only(20_000) }, "registrations"]
  ].freeze

  test "the email for a comp says there is nothing to pay, and names no amount" do
    skip if recording?
    event(fee: FEE)
    entry = golfer
    perform_enqueued_jobs { post "/api/v1/golfers/#{entry.id}/verify_payment", params: { payment_method: "comp" }, headers: auth_headers, as: :json }
    mail = ActionMailer::Base.deliveries.last
    assert_match "Entry Confirmed", mail.subject
    assert_match(/nothing to pay/, mail.body.encoded)
    assert_no_match(/\$\d/, mail.body.encoded)
  end

  test "an edit that marks an entry paid again records who did it, not whoever took the undone payment" do
    skip if recording?
    COMP_ENTRIES.each do |kind, build, path|
      event(fee: FEE)
      entry = build.call(self)
      entry.update_columns(payment_verified_by_name: "Someone Earlier", payment_verified_at: 2.days.ago, agreed_amount_cents: 20_000)
      patch "/api/v1/#{path}/#{entry.id}", params: { path.singularize => { payment_status: "paid", payment_method: "cash", payment_amount_cents: 20_000 }, seen_updated_at: seen(entry) }, headers: auth_headers, as: :json
      assert_response :success, kind
      staff = users(:super_admin)
      assert_equal [staff.id, staff.name || staff.email], entry.reload.values_at(:payment_verified_by_id, :payment_verified_by_name), kind
      assert_in_delta Time.current, entry.payment_verified_at, 60
    end
  end

  test "payment details for a sponsored golfer are refused and save nothing" do
    skip if recording?
    event(fee: FEE)
    { "unpaid" => :unprocessable_entity, "paid" => :success }.each do |status, answer|
      entry = golfer(payment_type: "sponsor", payment_status: status)
      before = entry.reload.attributes
      assert_no_difference("ActivityLog.count") do
        assert_no_enqueued_jobs { OTHER_DOORS["payment_details"].call(self, entry) }
      end
      assert_response answer, status
      status == "paid" ? assert(response.parsed_body["already_paid"]) : assert_match("sponsor", response.parsed_body["error"])
      assert_equal before, entry.reload.attributes, status
    end
  end

  # --- Building -------------------------------------------------------------------

  def both(golfer) = [golfer.reload, golfer.registration.reload].map { |record| record.values_at(:payment_status, :payment_amount_cents) }

  # What the payment report says came in: entries, raffle, together, and raffle money still to take.
  def money_in
    get "/api/v1/tournaments/#{@event.id}/payment_report", headers: auth_headers
    response.parsed_body["summary"].values_at("registration_revenue_cents", "raffle_revenue_cents", "total_revenue_cents", "raffle_pending_revenue_cents")
  end

  def event(fee:, **attributes)
    @event = Tournament.create!(organization: @org, name: "Sample Classic", slug: "sample-#{SecureRandom.hex(4)}", year: 2027, status: "open",
                                registration_open: true, team_size: 2, allow_partial_teams: true, max_capacity: 100, waitlist_enabled: true,
                                entry_fee: fee, employee_entry_fee: EMPLOYEE_FEE, **attributes)
  end

  def golfer(**attributes)
    @event.golfers.create!(name: "Sample Player", email: "sample-#{SecureRandom.hex(5)}@example.test", phone: "+16715550142", team_category: "Male",
                           payment_type: "pay_on_day", payment_status: "unpaid", registration_status: "confirmed", waiver_accepted_at: Time.current, **attributes)
  end

  # An imported entry is a golfer and a team registration that point at each other.
  def imported(cents, team:, **attributes)
    golfer(payment_amount_cents: cents, **attributes).tap { |record| team_only(team, golfer: record, **attributes.slice(:registration_status, :payment_status)) }.reload
  end

  def team_only(cents, **attributes)
    Registration.create!(organization: @org, tournament: @event, team_name: "Sample Team", contact_name: "Sample Player", contact_email: "team@example.test",
                         registration_source: "admin", registration_status: "confirmed", payment_type: "pay_on_day", payment_status: "unpaid", payment_amount_cents: cents,
                         team_members_attributes: [{ name: "Sample Player", position: 1, is_captain: true }], **attributes)
  end

  # --- Paying online. Stripe is never called: what it would be asked for is kept here. ---

  HOST = "paid-table.localhost"

  def take_cards
    ENV["PLATFORM_STRIPE_SECRET_KEY"] = "sk_live_paid_table"
    @org.organization_domains.create!(hostname: HOST, is_primary: true)
    @org.organization_payment_config.update!(payment_mode: "platform_collect", processor_provider: "stripe")
  end

  # What the checkout asks for, and what a golfer's payment link says.
  def asked_online(entry)
    entry.generate_payment_token! if entry.payment_token.blank?
    entry.update_columns(stripe_checkout_session_id: nil)
    Payments::Entry.for(entry).attempts.delete_all # As if nobody had asked before.
    asked = nil
    original = Stripe::Checkout::Session.method(:create)
    Stripe::Checkout::Session.define_singleton_method(:create) do |params, _opts = {}|
      asked = params[:line_items].sum { |line| line[:price_data][:unit_amount] * line[:quantity] }
      Struct.new(:id, :url).new("cs_#{SecureRandom.hex(6)}", "https://checkout.stripe.test/new")
    end
    post "/api/v1/checkout", params: { payment_token: entry.payment_token }, headers: { "Host" => HOST }, as: :json
    assert_includes [["200", nil], ["409", "amount_to_check"]], [response.code, response.parsed_body["code"]]
    get "/api/v1/payment_links/#{entry.payment_token}", headers: { "Host" => HOST } if entry.is_a?(Golfer)
    [asked, (response.parsed_body["entry_fee_cents"] if entry.is_a?(Golfer))]
  ensure
    Stripe::Checkout::Session.define_singleton_method(:create, original)
  end

  # What the old window left: the $300 it filled in, and a log entry with the method but no amount.
  def old_window(method, **attributes)
    golfer(payment_status: "paid", payment_method: method, payment_amount_cents: 30_000, paid_at: Time.current, payment_verified_at: Time.current, **attributes).tap do |g|
      ActivityLog.log(admin: users(:super_admin), action: "payment_marked", target: g, details: "Sample", metadata: { payment_method: method, receipt_number: "" })
    end
  end

  def rows = get(admin_event_path, headers: auth_headers) && response.parsed_body["golfers"].index_by { |row| row["id"] }

  def correct(golfer, cents, page = seen(golfer))
    patch "/api/v1/golfers/#{golfer.id}/mark_paid", params: { correction: true, payment_amount_cents: cents, amount_typed: true, seen_updated_at: page }.compact, headers: auth_headers, as: :json
  end

  def correct_team(team, cents)
    post "/api/v1/registrations/#{team.id}/verify_payment", params: { correction: true, payment_amount_cents: cents, amount_typed: true, seen_updated_at: seen(team) }, headers: auth_headers, as: :json
  end

  # The entry's version on the page someone is looking at.
  def seen(entry) = @page || entry.class.find(entry.id).updated_at.as_json

  # Once the request holds the lock, nobody else can record a payment, so reads after that don't count.
  def paid_after_read(nth, entry)
    reads = 0
    outcome = :no_such_read
    watch = ActiveSupport::Notifications.subscribe("sql.active_record") do |*, query|
      next unless reads < nth && query[:sql].match?(/\ASELECT .*FROM "golfers" WHERE .*"golfers"."id" = /)
      next reads = nth if query[:sql].include?("FOR UPDATE")

      reads += 1
      next if reads < nth

      Golfer.where(id: entry.id).update_all(payment_status: "paid", payment_amount_cents: 10_000, updated_at: 1.second.from_now)
      outcome = :paid
    end
    yield
    outcome
  ensure
    ActiveSupport::Notifications.unsubscribe(watch)
  end

  def add_mulligan(golfer)
    item = @event.tournament_add_ons.create!(organization: @org, name: "Mulligan", price_cents: MULLIGAN, max_quantity_per_order: 5, active: true)
    golfer.golfer_add_ons.create!(organization: @org, tournament: @event, tournament_add_on: item, quantity: 1, unit_price_cents: MULLIGAN)
  end

  # --- Doing ----------------------------------------------------------------------

  def recording? = ENV["PAID_TABLE"] == "record"

  # The window sends an amount only when one was typed. On main it always sent $300.
  def mark_paid(golfer, method, typed = nil)
    typed ||= 30_000 if recording?
    patch "/api/v1/golfers/#{golfer.id}/mark_paid", params: { payment_method: method, payment_amount_cents: typed, amount_typed: (true if typed) }.compact, headers: auth_headers, as: :json
    assert_response :success
  end

  # The check-in window has no Comp, so a comp is promoted there and marked paid in the other window.
  # On main the check-in window sent the event's price.
  def promote(golfer, method, typed = nil)
    typed ||= golfer.expected_entry_fee_cents if recording?
    comp = method == "comp"
    params = comp ? { mark_paid: false } : { mark_paid: true, payment_method: method, payment_amount_cents: typed, amount_typed: (true if typed) }.compact
    post "/api/v1/golfers/#{golfer.id}/promote_and_checkin", params: params, headers: auth_headers, as: :json
    assert_response :success
    mark_paid(golfer, method) if comp
  end

  def add_paid(attributes = {}, **params)
    post admin_golfers_path,
         params: { golfer: { name: "Sample Walk-in", email: "walkin@example.test", phone: "+16715550177", team_category: "Male", payment_type: "pay_on_day", payment_status: "paid",
                             payment_method: "cash", registration_status: "confirmed", waiver_accepted_at: Time.current }.merge(attributes) }.merge(params),
         headers: auth_headers, as: :json
  end

  def admin_golfers_path(id = nil) = ["/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}/golfers", id].compact.join("/")

  def admin_event_path = "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}"

  def assert_refused(amount, where)
    assert_response :unprocessable_entity, "#{where} took #{amount.inspect}"
    assert_equal "invalid_amount", response.parsed_body["code"], where
  end

  # The same five places, for the comps.
  def comp_counts
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments", headers: auth_headers
    listed = response.parsed_body
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}", headers: auth_headers
    page = response.parsed_body
    rows = page.values_at("golfers", "teams").compact.flatten
    get "/api/v1/tournaments/#{@event.id}/payment_report", headers: auth_headers
    { list: listed["tournaments"].find { |row| row["id"] == @event.id }["comp_count"],
      page: page.dig("stats", "comp"),
      rows: rows.count { |row| row["payment_status"] == "paid" && row["registration_status"] != "cancelled" && row["payment_type"] != "sponsor" && (row["payment_method"].presence || row["payment_type"]) == "comp" },
      report: response.parsed_body.dig("summary", "registration_comp_count"),
      settlement: Settlements::Calculator.call(@event.reload).breakdown_json.dig("comps", "count") }
  end

  # The five places an organizer reads this money. Paid Teams and its CSV print the row's booked amount;
  # on main they printed the saved amount, or the event's fee when that was missing or zero.
  def totals
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments", headers: auth_headers
    assert_response :success, response.body.first(300)
    listed = response.parsed_body["tournaments"].find { |row| row["id"] == @event.id }["revenue"]
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}", headers: auth_headers
    page = response.parsed_body
    teams = page.values_at("golfers", "teams").compact.flatten.select { |row| row["payment_status"] == "paid" && row["payment_type"] != "sponsor" }.sum do |row|
      row.fetch("booked_amount_cents") { row["payment_amount_cents"].to_i.nonzero? || @event.entry_fee.to_i }
    end
    get "/api/v1/tournaments/#{@event.id}/payment_report", headers: auth_headers
    report = response.parsed_body.dig("summary", "registration_revenue_cents")
    settlement = Settlements::Calculator.call(@event.reload).breakdown_json.dig("direct_collected", "registrations", "gross_cents")
    REPORTS.zip([listed, page.dig("stats", "revenue"), teams, report, settlement]).to_h
  end
end
