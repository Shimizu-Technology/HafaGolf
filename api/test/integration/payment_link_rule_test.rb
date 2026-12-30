# frozen_string_literal: true

require "test_helper"

# Staff can send a payment link only to someone its own page, /pay, asks to pay (issue #70). The event page's button,
# both ways to send one, and /pay itself all ask Payments::Entry#payment_state.
class PaymentLinkRuleTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  FEE = 15_000

  # What the entry is, what /pay says about it, and why no link goes out.
  ENTRIES = {
    "confirmed and unpaid" => [{}, "unpaid", nil],
    "added by staff and waiting for a payment" => [{ registration_status: "pending" }, "unpaid", nil],
    "on the waitlist" => [{ registration_status: "waitlist" }, "waitlist", "on the waitlist"],
    "paid" => [{ payment_status: "paid", payment_method: "cash" }, "already_paid", "already paid"],
    "paid on the waitlist" => [{ payment_status: "paid", payment_method: "cash", registration_status: "waitlist" }, "already_paid", "already paid"],
    "refunded" => [{ payment_status: "refunded" }, "closed", "refunded or disputed"],
    "disputed" => [{ payment_status: "disputed" }, "closed", "refunded or disputed"],
    "cancelled" => [{ registration_status: "cancelled" }, "not_payable", "cancelled"],
    "a payment already started" => [{ payment_status: "pending" }, "checking", "payment already started"]
  }.freeze

  def setup
    super
    @org = Organization.create!(name: "Link Rule Club", slug: "link-rule-#{SecureRandom.hex(4)}")
    OrganizationPaymentConfig.create!(organization: @org, payment_mode: "offline", processor_provider: "none")
    @event = @org.tournaments.create!(name: "Link Rule Open", slug: "link-rule-open", year: 2027, event_date: "2027-05-15",
                                      status: "open", registration_open: true, entry_fee: FEE, max_capacity: 100,
                                      team_size: 2, allow_partial_teams: true, waitlist_enabled: true)
    authenticate_as(users(:super_admin))
  end

  ENTRIES.each do |kind, (details, says, reason)|
    test "#{kind}: the button, both ways to send a link, and the page behind it agree" do
      agree(golfer(**details), says, reason)
    end
  end

  test "a team on the waitlist, or on an outside payment page, counts for its golfer too" do
    entry = golfer
    team = Registration.create!(organization: @org, tournament: @event, golfer: entry, team_name: "Sample Team", contact_name: entry.name,
                                contact_email: "team@example.test", registration_source: "admin", registration_status: "waitlist",
                                payment_type: "stripe", payment_status: "unpaid", payment_amount_cents: FEE,
                                team_members_attributes: [{ name: entry.name, position: 1, is_captain: true }])
    agree(entry, "waitlist", "on the waitlist")

    team.update_columns(registration_status: "confirmed")
    PaymentAttempt.create!(organization: @org, tournament: @event, registration: team, kind: "external", status: "open", amount_cents: FEE)
    agree(entry, "checking", "payment already started")
  end

  # The page shows the saved golfer before its list has loaded again.
  test "a saved edit says whether a link can be sent now" do
    entry = golfer(payment_status: "paid", payment_method: "cash")
    edit = lambda do |**changes|
      patch "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}/golfers/#{entry.id}",
            params: { golfer: changes, seen_updated_at: entry.reload.updated_at.as_json }, headers: auth_headers, as: :json
      assert_response :success
      saved = response.parsed_body["golfer"] || response.parsed_body
      assert_equal row(entry).fetch("can_send_payment_link"), saved["can_send_payment_link"]
      saved["can_send_payment_link"]
    end
    assert edit.call(payment_status: "unpaid")
    assert_not edit.call(registration_status: "waitlist")
    assert edit.call(registration_status: "confirmed")
    assert_not edit.call(payment_status: "paid", payment_method: "cash")
  end

  test "so does every other answer the event page puts in its row" do
    page = "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}/golfers"
    says = lambda do |path, entry, **sent|
      post path, params: { seen_updated_at: entry.reload.updated_at.as_json, **sent }, headers: auth_headers, as: :json
      assert_response :success, path
      saved = response.parsed_body["golfer"] || response.parsed_body
      assert_equal [false, false], [saved["can_send_payment_link"], row(entry)["can_send_payment_link"]], path
    end
    entry = golfer
    2.times { says.call("/api/v1/golfers/#{entry.id}/verify_payment", entry, payment_method: "cash") } # The second is told it was paid already.
    says.call("#{page}/#{entry.id}/refund", entry)
    entry = golfer
    says.call("#{page}/#{entry.id}/cancel", entry)
  end

  test "the event page asks about started payments once, not once for each golfer" do
    3.times { golfer }
    asked = []
    counting = ->(*, payload) { asked << payload[:sql] if payload[:sql].include?('FROM "payment_attempts"') }
    ActiveSupport::Notifications.subscribed(counting, "sql.active_record") { row(golfer) }
    assert_operator asked.size, :<=, 2, asked.join("\n")
  end

  private

  def golfer(**details)
    n = SecureRandom.hex(3)
    @event.golfers.create!(name: "Sample #{n}", email: "sample-#{n}@example.test", phone: "+16715550100", team_category: "Male",
                           registration_status: "confirmed", payment_status: "unpaid", payment_type: "stripe", waiver_accepted_at: Time.current)
          .tap { |entry| entry.update_columns(payment_token: "tok-#{n}", payment_amount_cents: FEE, **details) }
  end

  def row(entry)
    get "/api/v1/admin/organizations/#{@org.slug}/tournaments/#{@event.slug}", headers: auth_headers
    assert_response :success
    response.parsed_body.fetch("golfers").find { |golfer| golfer["id"] == entry.id }
  end

  def agree(entry, says, reason)
    get "/api/v1/payment_links/#{entry.payment_token}"
    assert_equal says, response.parsed_body["state"] || response.parsed_body["code"]
    assert_equal reason.nil?, row(entry).fetch("can_send_payment_link")

    clear_enqueued_jobs
    post "/api/v1/golfers/#{entry.id}/send_payment_link", headers: auth_headers, as: :json
    assert_response(reason ? :unprocessable_entity : :success)
    assert_includes response.parsed_body["error"], "No payment link was sent" if reason
    assert_enqueued_jobs(reason ? 0 : 1)

    clear_enqueued_jobs
    post "/api/v1/golfers/bulk_send_payment_links", params: { golfer_ids: [entry.id], tournament_id: @event.id }, headers: auth_headers, as: :json
    assert_equal [reason].compact, response.parsed_body["skipped_reasons"].pluck("reason")
    assert_enqueued_jobs(reason ? 0 : 1)
  end
end
