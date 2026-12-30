# frozen_string_literal: true

require "test_helper"

# An event whose date or price is not confirmed says so, and never takes online entries.
class Api::V1::TentativeDetailsTest < ActionDispatch::IntegrationTest
  def setup
    super
    @admin = admins(:admin_one)
    @admin.update!(clerk_id: "test_clerk_#{@admin.id}") if @admin.clerk_id.nil?
    authenticate_as(@admin)
    @org = organizations(:org_one)
    @other_open = tournaments(:tournament_one)
    @event = @org.tournaments.create!(
      name: "Sample Tentative Open", slug: "sample-tentative-#{SecureRandom.hex(3)}", year: 2027, status: "closed",
      registration_open: false, event_date: "2027-05-15", entry_fee: 15_000, public_listed: true,
      config: { "registration_opens_at" => "2027-03-15" }
    )
  end

  test "an organizer marks the date and price tentative, and the public pages are told" do
    save_event(tentative_date: true, tentative_price: "true")
    assert_response :success
    assert_equal [true, true], response.parsed_body.values_at("tentative_date", "tentative_price")
    assert_equal "2027-03-15", @event.reload.registration_opens_at, "the other settings stay"

    get "/api/v1/organizations/#{@org.slug}/tournaments/#{@event.slug}"
    assert_response :success
    event = response.parsed_body["tournament"] || response.parsed_body
    assert_equal [true, true], event.values_at("tentative_date", "tentative_price")

    get "/api/v1/organizations/#{@org.slug}/tournaments"
    listed = response.parsed_body.find { |item| item["slug"] == @event.slug }
    assert_equal [true, true], listed.values_at("tentative_date", "tentative_price")
  end

  test "saving something else leaves the switches as they were" do
    save_event(tentative_date: true)
    save_event(name: "Renamed Open", tentative_price: false)
    assert_response :success
    assert_equal [true, false], [@event.reload.tentative_date, @event.tentative_price]
  end

  test "an event can start out tentative, but not with registration open" do
    post "/api/v1/admin/tournaments", params: { tournament: new_event }, headers: auth_headers, as: :json
    assert_response :created
    assert_equal [true, false], response.parsed_body.values_at("tentative_date", "tentative_price")

    assert_no_difference "Tournament.count" do
      post "/api/v1/admin/tournaments", params: { tournament: new_event.merge(registration_open: true) }, headers: auth_headers, as: :json
    end
    assert_response :unprocessable_entity
  end

  test "registration can't be switched on while either is tentative" do
    { tentative_date: "The event date is marked tentative. Confirm it before opening online registration.",
      tentative_price: "The event price is marked tentative. Confirm it before opening online registration." }.each do |field, message|
      @event.update!(config: { field.to_s => true })
      save_event(registration_open: true)
      assert_response :unprocessable_entity
      assert_equal [message], response.parsed_body["errors"]
      assert_not @event.reload.registration_open?
    end
  end

  test "the open button refuses and closes no other event" do
    @event.update!(config: { "tentative_date" => true, "tentative_price" => true })
    post "/api/v1/tournaments/#{@event.id}/open", headers: auth_headers
    assert_response :unprocessable_entity
    assert_equal "The event date and price are marked tentative. Confirm them before opening online registration.", response.parsed_body["error"]
    assert_equal "closed", @event.reload.status
    assert_equal ["open", true], [@other_open.reload.status, @other_open.registration_open]
  end

  test "an event taking entries can't be marked tentative until registration is closed" do
    patch "/api/v1/tournaments/#{@other_open.id}", params: { tournament: { tentative_price: true } }, headers: auth_headers, as: :json
    assert_response :unprocessable_entity
    assert_not @other_open.reload.tentative_price

    patch "/api/v1/tournaments/#{@other_open.id}", params: { tournament: { tentative_price: true, registration_open: false } }, headers: auth_headers, as: :json
    assert_response :success
    assert @other_open.reload.tentative_price
  end

  test "confirming both lets registration open, in one save or with the button" do
    @event.update!(config: { "tentative_date" => true })
    save_event(tentative_date: false, registration_open: true)
    assert_response :success
    assert @event.reload.registration_open?

    @event.update!(registration_open: false, config: { "tentative_date" => false })
    post "/api/v1/tournaments/#{@event.id}/open", headers: auth_headers
    assert_response :success
    assert @event.reload.registration_open?
  end

  test "an event left open and tentative by a clash of two saves still takes no entries" do
    @other_open.update_columns(config: { "tentative_date" => true })
    assert_not @other_open.reload.can_register?
  end

  test "walk-ins at the desk are not online registration" do
    @event.update!(config: { "tentative_price" => true })
    save_event(walkin_registration_open: true)
    assert_response :success
  end

  test "an organizer of another organization can't change it" do
    other = Organization.create!(name: "Other Sample Club", slug: "other-sample-#{SecureRandom.hex(3)}")
    outsider = User.create!(email: "outsider-#{SecureRandom.hex(3)}@example.com", name: "Outsider", role: "org_admin", clerk_id: "clerk_#{SecureRandom.hex(4)}")
    other.add_admin(outsider)
    authenticate_as(outsider)
    save_event(tentative_date: true)
    assert_includes [403, 404], response.status
    assert_not @event.reload.tentative_date
  end

  test "a copy keeps the price and whether it is tentative, and gets a date of its own" do
    @event.update!(config: { "tentative_date" => true, "tentative_price" => true })
    copy = @event.copy_for_next_year
    assert_equal [false, true], [copy.tentative_date, copy.tentative_price]
  end

  private

  def save_event(attributes)
    patch "/api/v1/tournaments/#{@event.id}", params: { tournament: attributes }, headers: auth_headers, as: :json
  end

  def new_event
    { organization_id: @org.id, name: "Sample New Open", year: 2027, status: "draft", tentative_date: true }
  end
end
