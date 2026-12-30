# frozen_string_literal: true

require "test_helper"
require "support/fake_stripe"

# The same rule with real, separate database connections and with row-level security in force: two people (or
# two taps) at the same moment, and an app role that sees nothing outside its own organization.
class OnePaymentUnderLoadTest < ActionDispatch::IntegrationTest
  self.use_transactional_tests = false

  ROLE = "hafagolf_rls_test_role"
  KEY = "sk_live_under_load"

  def setup
    super
    @env = %w[PLATFORM_STRIPE_SECRET_KEY PLATFORM_STRIPE_WEBHOOK_SECRET APP_ENV].index_with { |name| ENV[name] }
    ENV.update("PLATFORM_STRIPE_SECRET_KEY" => KEY, "PLATFORM_STRIPE_WEBHOOK_SECRET" => "whsec_under_load")
    ENV["APP_ENV"] = nil
    @connection = ActiveRecord::Base.connection
    TenantRls.apply!(@connection)
    TenantRls.setup_app_role!(@connection, role_name: ROLE)
    @stripe = FakeStripe.new
    TenantContext.with_platform_access do
      @org, @other = %w[a b].map { |name| Organization.create!(name: "Under Load #{name}", slug: "under-load-#{name}-#{SecureRandom.hex(3)}") }
      @host, @other_host = [@org, @other].map { |org| org.organization_domains.create!(hostname: "#{org.slug}.example.com", is_primary: true).hostname }
      [@org, @other].each { |org| OrganizationPaymentConfig.create!(organization: org, payment_mode: "platform_collect", processor_provider: "stripe") }
      @event, @other_event = [@org, @other].map do |org|
        org.tournaments.create!(name: "Under Load Classic", slug: "under-load-#{SecureRandom.hex(3)}", year: 2027, status: "open", registration_open: true,
                                team_size: 2, allow_partial_teams: true, capacity_unit: "players", entry_fee: 10_000)
      end
      @admin, @other_admin = [@org, @other].map do |org|
        user = User.create!(email: "load-#{SecureRandom.hex(4)}@example.test", name: "Sample Admin", role: "org_admin", clerk_id: "clerk_#{SecureRandom.hex(6)}")
        OrganizationMembership.create!(user: user, organization: org, role: "admin")
        user
      end
      @team = @event.registrations.create!(
        organization: @org, registration_source: "public", registration_status: "confirmed", payment_type: "stripe", payment_status: "unpaid", payment_amount_cents: 10_000,
        team_members_attributes: [{ name: "Sample Player", email: "load-team@example.test", phone: "+16715550143" }]
      ).tap(&:generate_payment_token!)
    end
  end

  def teardown
    @connection.execute("RESET ROLE")
    TenantContext.with_platform_access do
      orgs = [@org, @other].compact.map(&:id)
      events = Tournament.where(organization_id: orgs).ids
      teams = Registration.where(tournament_id: events).ids
      PaymentAttempt.where(organization_id: orgs).delete_all
      ActivityLog.where(organization_id: orgs).or(ActivityLog.where(tournament_id: events)).delete_all
      RaffleTicket.where(tournament_id: events).delete_all
      TeamMember.where(registration_id: teams).delete_all
      Registration.where(id: teams).delete_all
      Golfer.where(tournament_id: events).delete_all
      OrganizationPaymentConfig.where(organization_id: orgs).delete_all
      OrganizationDomain.where(organization_id: orgs).delete_all
      OrganizationMembership.where(organization_id: orgs).delete_all
      Tournament.where(id: events).delete_all
      Organization.where(id: orgs).delete_all
      User.where(id: [@admin, @other_admin].compact.map(&:id)).delete_all
    end
    @env&.each { |name, value| ENV[name] = value }
    super
  end

  test "two presses at the same moment make one checkout" do
    @stripe.fail[:slow] = 0.3
    answers = @stripe.use { together(3) { |session| pay(session, @team) } }
    assert_equal 1, @stripe.created.size
    assert_equal 1, attempts.count
    opened = answers.filter_map { |status, body| body["checkout_url"] if status == 200 }
    assert_equal [@stripe.created.sole.url], opened.uniq
    assert_empty answers.map(&:first) - [200, 409, 503], answers.inspect
  end

  test "a price change while a checkout is being made leaves nothing payable at the old price" do
    @stripe.fail[:slow] = 0.4
    @stripe.use do
      paying = Thread.new { on_own_connection { pay(open_session, @team) } }
      sleep 0.15
      patch "/api/v1/registrations/#{@team.id}", params: { registration: { payment_amount_cents: 6_000 } }, headers: headers_for(@admin), as: :json
      paying.join
    end
    saved = price
    if response.successful?
      assert_equal 6_000, saved
      assert_empty @stripe.payable.reject { |checkout| checkout.amount_total == 6_000 }
    else
      assert_equal [409, 10_000], [response.status, saved]
    end
  end

  test "a payment and a second press at the same moment end as one paid entry" do
    @stripe.use do
      pay(self, @team)
      paid = @stripe.pay(JSON.parse(response.body)["session_id"])
      together(2) { |session| confirm(session, paid.id) }
      pay(self, @team)
      assert_not_equal 200, response.status, response.body
    end
    assert_equal [["paid", nil]], TenantContext.with_platform_access { attempts.pluck(:status, :review_reason) }
    assert_equal 1, TenantContext.with_platform_access { ActivityLog.where(tournament_id: @event.id, action: "payment_completed").count }
  end

  test "with row-level security in force the whole path works, and another organization sees and changes nothing" do
    path = "/api/v1/tournaments/#{@event.id}/payment_attempts"
    as_app_role do
      assert TenantRls.status(@connection)[:enforced_for_current_role]
      assert_equal 0, PaymentAttempt.count
      @stripe.use do
        get "/api/v1/payment_links/#{@team.payment_token}", headers: { "X-Tenant-Host" => @host }
        assert_response :success, response.body
        get "/api/v1/payment_links/#{@team.payment_token}", headers: { "X-Tenant-Host" => @other_host }
        assert_response :not_found

        pay(self, @team)
        assert_response :success, response.body
        TenantContext.with_organization(@other) { assert_equal 0, PaymentAttempt.count }
        TenantContext.with_organization(@org) { assert_equal 1, PaymentAttempt.count }

        # The page is open, so a new price closes it first.
        patch "/api/v1/registrations/#{@team.id}", params: { registration: { payment_amount_cents: 7_000 } }, headers: headers_for(@admin), as: :json
        assert_response :success, response.body
        assert_empty @stripe.payable

        @stripe.fail[:create] = Stripe::APIConnectionError.new("no answer")
        pay(self, @team)
        @stripe.fail.clear
        [["check", {}], ["release", { account_checked: true }]].each do |action, extra|
          post "#{path}/#{action}", params: { registration_id: @team.id, **extra }, headers: headers_for(@other_admin), as: :json
          assert_includes [403, 404], response.status
          post "#{path}/#{action}", params: { registration_id: @team.id, **extra }, headers: headers_for(@admin), as: :json
          assert_response :success, response.body
        end
        get path, headers: headers_for(@other_admin)
        assert_includes [403, 404], response.status

        pay(self, @team)
        assert_response :success, response.body
        notice(@stripe.pay(JSON.parse(response.body)["session_id"]))
        assert_response :ok
      end
      get path, headers: headers_for(@admin)
      assert_equal [], JSON.parse(response.body)["payments"], response.body
    end
    TenantContext.with_platform_access { assert_equal ["paid", 7_000], @team.reload.values_at(:payment_status, :payment_amount_cents) }
  end

  private

  def attempts = PaymentAttempt.where(registration_id: @team.id)
  def price = TenantContext.with_platform_access { Registration.where(id: @team.id).pick(:payment_amount_cents) }
  def headers_for(user) = { "Authorization" => "Bearer test_token_#{user.id}" }

  def pay(session, team)
    session.post "/api/v1/checkout", params: { payment_token: team.payment_token }, headers: { "X-Tenant-Host" => @host }, as: :json
  end

  def confirm(session, id)
    session.post "/api/v1/checkout/confirm", params: { session_id: id }, headers: { "X-Tenant-Host" => @host }, as: :json
  end

  def notice(checkout)
    object = { id: checkout.id, payment_status: "paid", payment_intent: checkout.payment_intent, amount_total: checkout.amount_total, metadata: checkout.metadata }
    payload = { id: "evt_#{SecureRandom.hex(4)}", type: "checkout.session.completed", livemode: true, data: { object: object } }.to_json
    at = Time.current
    signature = Stripe::Webhook::Signature.compute_signature(at, payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    post "/api/v1/webhooks/stripe", params: payload,
         headers: { "HTTP_STRIPE_SIGNATURE" => Stripe::Webhook::Signature.generate_header(at, signature), "CONTENT_TYPE" => "application/json" }
  end

  # Each thread has its own connection, as separate requests do on the server.
  def together(count)
    gate = Queue.new
    threads = Array.new(count) do
      Thread.new do
        on_own_connection do
          session = open_session
          gate.pop
          yield session
          [session.response.status, JSON.parse(session.response.body)]
        end
      end
    end
    count.times { gate << true }
    threads.map(&:value)
  end

  def on_own_connection(&block) = ActiveRecord::Base.connection_pool.with_connection(&block)

  def as_app_role
    @connection.execute("SET ROLE #{ROLE}")
    yield
  ensure
    @connection.execute("RESET ROLE")
  end
end
