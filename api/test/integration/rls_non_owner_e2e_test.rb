# frozen_string_literal: true

require "test_helper"

# End-to-end HTTP smoke test running against PostgreSQL as a NON-OWNER, NON-BYPASSRLS
# database role (`hafagolf_rls_test_role`) so FORCE ROW LEVEL SECURITY is actively
# enforced by the database engine across real Rails controller requests:
# public registration -> admin list + cross-org isolation -> raffle draw readiness -> raffle draw.
class RlsNonOwnerE2eTest < ActionDispatch::IntegrationTest
  self.use_transactional_tests = false

  TEST_ROLE = "hafagolf_rls_test_role"

  setup do
    @connection = ActiveRecord::Base.connection
    TenantRls.apply!(@connection)
    TenantRls.setup_app_role!(@connection, role_name: TEST_ROLE)

    TenantContext.with_platform_access do
      @org_a = Organization.create!(
        name: "E2E RLS Org A",
        slug: "e2e-rls-a-#{SecureRandom.hex(3)}",
        primary_color: "#1B3A4B",
        settings: { "features" => { "raffle" => true, "waitlist" => true } }
      )
      @org_b = Organization.create!(
        name: "E2E RLS Org B",
        slug: "e2e-rls-b-#{SecureRandom.hex(3)}",
        primary_color: "#0F766E",
        settings: { "features" => { "raffle" => true, "waitlist" => true } }
      )

      @domain_a = @org_a.organization_domains.create!(hostname: "e2e-a-#{SecureRandom.hex(3)}.example.com", is_primary: true)
      @domain_b = @org_b.organization_domains.create!(hostname: "e2e-b-#{SecureRandom.hex(3)}.example.com", is_primary: true)

      @tournament_a = @org_a.tournaments.create!(
        name: "E2E Alpha Cup",
        slug: "e2e-alpha-#{SecureRandom.hex(3)}",
        year: 2027,
        status: "open",
        registration_open: true,
        raffle_enabled: true,
        entry_fee: 12_500,
        max_capacity: 144
      )
      @tournament_b = @org_b.tournaments.create!(
        name: "E2E Beta Cup",
        slug: "e2e-beta-#{SecureRandom.hex(3)}",
        year: 2027,
        status: "open",
        registration_open: true,
        raffle_enabled: true,
        entry_fee: 12_500,
        max_capacity: 144
      )

      @admin_a = User.create!(
        email: "e2e-admin-a-#{SecureRandom.hex(3)}@example.com",
        name: "E2E Admin A",
        role: "org_admin",
        clerk_id: "clerk_e2e_a_#{SecureRandom.hex(4)}"
      )
      OrganizationMembership.create!(user: @admin_a, organization: @org_a, role: "admin")

      @admin_b = User.create!(
        email: "e2e-admin-b-#{SecureRandom.hex(3)}@example.com",
        name: "E2E Admin B",
        role: "org_admin",
        clerk_id: "clerk_e2e_b_#{SecureRandom.hex(4)}"
      )
      OrganizationMembership.create!(user: @admin_b, organization: @org_b, role: "admin")

      @prize_a = @tournament_a.raffle_prizes.create!(
        name: "E2E Grand Prize",
        value_cents: 50_000,
        tier: "grand",
        position: 1
      )
      @ticket_a = @tournament_a.raffle_tickets.create!(
        ticket_number: "E2E27-0001",
        sequence_number: 1,
        purchaser_name: "Alice Ticket",
        purchaser_email: "alice-ticket@example.com",
        purchaser_phone: "+16715554001",
        price_cents: 1_000,
        payment_status: "paid",
        payment_method: "cash",
        purchased_at: Time.current
      )
      MessageDelivery.create!(
        organization: @org_a,
        tournament: @tournament_a,
        messageable: @ticket_a,
        channel: "sms",
        provider: "clicksend",
        purpose: "raffle_purchase_confirmation",
        recipient: "+16715554001",
        status: "delivered"
      )
    end
  end

  teardown do
    @connection.execute("RESET ROLE") rescue nil
    TenantContext.with_platform_access do
      t_ids = [@tournament_a&.id, @tournament_b&.id].compact
      o_ids = [@org_a&.id, @org_b&.id].compact
      u_ids = [@admin_a&.id, @admin_b&.id].compact

      ActivityLog.where(tournament_id: t_ids).delete_all if t_ids.any?
      ActivityLog.where(organization_id: o_ids).delete_all if o_ids.any?
      OrganizationPaymentConfig.where(organization_id: o_ids).delete_all if o_ids.any?
      Donation.where(tournament_id: t_ids).delete_all if t_ids.any?
      SponsorSlot.where(sponsor_id: Sponsor.where(tournament_id: t_ids).select(:id)).delete_all if t_ids.any?
      Sponsor.where(tournament_id: t_ids).delete_all if t_ids.any?
      SponsorTier.where(tournament_id: t_ids).delete_all if t_ids.any?
      GolferAddOn.where(registration_id: Registration.where(tournament_id: t_ids).select(:id)).delete_all if t_ids.any?
      TournamentAddOn.where(tournament_id: t_ids).delete_all if t_ids.any?
      TeamMember.where(registration_id: Registration.where(tournament_id: t_ids).select(:id)).delete_all if t_ids.any?
      Registration.where(tournament_id: t_ids).delete_all if t_ids.any?
      MessageDelivery.where(organization_id: o_ids).delete_all if o_ids.any?
      RafflePrize.where(tournament_id: t_ids).update_all(winning_ticket_id: nil) if t_ids.any?
      RaffleTicket.where(tournament_id: t_ids).delete_all if t_ids.any?
      RafflePrize.where(tournament_id: t_ids).delete_all if t_ids.any?
      Golfer.where(tournament_id: t_ids).delete_all if t_ids.any?
      Tournament.where(id: t_ids).delete_all if t_ids.any?
      OrganizationDomain.where(organization_id: o_ids).delete_all if o_ids.any?
      OrganizationMembership.where(organization_id: o_ids).delete_all if o_ids.any?
      Organization.where(id: o_ids).delete_all if o_ids.any?
      User.where(id: u_ids).delete_all if u_ids.any?
    end
  end

  test "full request flow executes cleanly under non-owner RLS role while blocking cross-tenant reads" do
    with_non_owner_role do
      # Confirm Postgres actually enforces RLS on this connection
      status = TenantRls.status(@connection)
      assert_equal true, status[:enforced_for_current_role], "Expected non-owner RLS enforcement"

      # 1. Public registration on Org A host succeeds under non-owner RLS role
      post "/api/v1/golfers",
           params: {
             tournament_id: @tournament_a.id,
             golfer: {
               name: "RLS E2E Player",
               email: "rls-e2e-#{SecureRandom.hex(4)}@example.com",
               phone: "671-555-8888",
               team_category: "Co-Ed",
               payment_type: "pay_on_day"
             },
             waiver_accepted: true
           },
           headers: { "X-Tenant-Host" => @domain_a.hostname }
      assert_response :created, "Public registration failed under non-owner RLS: #{response.body}"
      created_id = JSON.parse(response.body).dig("golfer", "id")
      assert_not_nil created_id

      # 2. Org A admin sees the registered golfer
      get "/api/v1/golfers",
          params: { tournament_id: @tournament_a.id },
          headers: auth_headers_for(@admin_a)
      assert_response :success
      golfers_a = JSON.parse(response.body)["golfers"]
      assert_includes golfers_a.map { |g| g["id"] }, created_id

      # 3. Org B admin CANNOT read Org A's tournament golfers
      get "/api/v1/golfers",
          params: { tournament_id: @tournament_a.id },
          headers: auth_headers_for(@admin_b)
      assert_includes [403, 404], response.status

      # 4. Org A admin checks raffle draw readiness under non-owner RLS role
      get "/api/v1/tournaments/#{@tournament_a.id}/raffle/draw_readiness",
          headers: auth_headers_for(@admin_a)
      assert_response :success
      readiness = JSON.parse(response.body)
      assert_equal 1, readiness["eligible_ticket_count"]

      # 5. Org A admin draws raffle prize under non-owner RLS role (skipped-wrapper action!)
      post "/api/v1/tournaments/#{@tournament_a.id}/raffle/prizes/#{@prize_a.id}/draw",
           headers: auth_headers_for(@admin_a)
      assert_response :success, "Raffle draw failed under non-owner RLS: #{response.body}"
      TenantContext.with_organization(@org_a) do
        @prize_a.reload
        assert_equal true, @prize_a.won
        assert_equal @ticket_a.id, @prize_a.winning_ticket_id
      end
    end
  end

  test "a saved entry with add-ons is found again under non-owner RLS, and only on its own organization" do
    add_on = TenantContext.with_organization(@org_a) do
      @tournament_a.tournament_add_ons.create!(name: "Mulligan", price_cents: 1_000, max_quantity_per_order: 5, active: true)
    end
    entry = {
      waiver_accepted: true,
      registration: {
        payment_type: "pay_on_day",
        team_members: (1..4).map { |n| { name: "Sample Player #{n}", email: "sample-#{n}@example.com", phone: "+1671555014#{n}", waiver_accepted: true } }
      },
      add_ons: [{ add_on_id: add_on.id, quantity: 1 }],
      entry_for: "field"
    }

    with_non_owner_role do
      path = "/api/v1/tournaments/#{@tournament_a.id}/registrations"
      post path, params: entry.merge(expected_total_cents: 1), headers: { "X-Tenant-Host" => @domain_a.hostname }, as: :json
      assert_response :conflict, response.body
      total = JSON.parse(response.body).dig("quote", "total_cents")

      post path, params: entry.merge(expected_total_cents: total), headers: { "X-Tenant-Host" => @domain_a.hostname }, as: :json
      assert_response :created, response.body
      token = JSON.parse(response.body).dig("registration", "payment_token")

      post "#{path}/resume", params: { payment_token: token }, headers: { "X-Tenant-Host" => @domain_a.hostname }, as: :json
      assert_response :success, response.body
      assert_equal total, JSON.parse(response.body).dig("registration", "payment_amount_cents")
      assert_equal "1× Mulligan", JSON.parse(response.body).dig("registration", "add_ons_summary")

      # A started checkout is asked about with this organization's own settings, read inside its scope.
      # Without them there is no processor to ask, so payment is not offered.
      TenantContext.with_organization(@org_a) { Registration.find_by!(payment_token: token).update!(stripe_checkout_session_id: "cs_started") }
      assert_equal "checking", resumed_state(path, token)

      TenantContext.with_organization(@org_a) do
        OrganizationPaymentConfig.create!(organization: @org_a, payment_mode: "client_processor", processor_provider: "stripe", test_mode: false,
                                          encrypted_public_key: "pk_live_rls_a", encrypted_secret_key: "sk_live_rls_a", encrypted_webhook_secret: "whsec_rls_a")
      end
      assert_equal "unpaid", resumed_state(path, token, checkout: ["open", "unpaid", total])
      # A payment that went in is saved there and then, and stays saved.
      assert_equal "paid", resumed_state(path, token, checkout: ["complete", "paid", total, "pi_rls_a"])
      assert_equal "paid", resumed_state(path, token)

      post "/api/v1/tournaments/#{@tournament_b.id}/registrations/resume", params: { payment_token: token }, headers: { "X-Tenant-Host" => @domain_b.hostname }, as: :json
      assert_response :not_found
      post "#{path}/resume", params: { payment_token: token }, headers: { "X-Tenant-Host" => @domain_b.hostname }, as: :json
      assert_response :not_found
    end
  end

  # What the reload says. `checkout` is what the stubbed processor answers, and only to this organization's key.
  def resumed_state(path, token, checkout: nil)
    original = Stripe::Checkout::Session.method(:retrieve)
    Stripe::Checkout::Session.define_singleton_method(:retrieve) do |id, opts = {}|
      raise Stripe::AuthenticationError, "not this organization's key" unless checkout && opts[:api_key] == "sk_live_rls_a"

      Struct.new(:id, :status, :payment_status, :amount_total, :payment_intent).new(id, *checkout)
    end
    post "#{path}/resume", params: { payment_token: token }, headers: { "X-Tenant-Host" => @domain_a.hostname }, as: :json
    assert_response :success, response.body
    JSON.parse(response.body)["state"]
  ensure
    Stripe::Checkout::Session.define_singleton_method(:retrieve, original)
  end

  test "refund endpoints and sponsor tier fallback execute cleanly under non-owner RLS while blocking cross-org admins" do
    donation_a = nil
    registration_a = nil
    sponsor_a = nil

    TenantContext.with_platform_access do
      @org_a.update!(settings: { "features" => { "donations" => true, "sponsors" => true } })
      @org_b.update!(settings: { "features" => { "donations" => true, "sponsors" => true } })

      donation_a = @tournament_a.donations.create!(
        organization: @org_a,
        donor_name: "RLS Donor",
        amount_cents: 5_000,
        payment_type: "cash",
        payment_method: "cash",
        payment_status: "paid",
        paid_at: 10.minutes.ago
      )
      registration_a = @tournament_a.registrations.new(
        organization: @org_a,
        team_name: "RLS Team",
        contact_name: "RLS Captain",
        contact_email: "rls-cap@example.com",
        payment_type: "pay_on_day",
        payment_method: "cash",
        payment_status: "paid",
        registration_status: "confirmed",
        payment_amount_cents: 15_000,
        paid_at: 10.minutes.ago
      )
      registration_a.save!(validate: false)

      tier_a = @tournament_a.sponsor_tiers.create!(
        organization: @org_a,
        key: "gold",
        label: "Gold Sponsor",
        price_cents: 50_000,
        max_quantity: 5
      )
      # payment_amount_cents = 0 exercises sponsor_tier.price_cents fallback strictly under non-owner RLS!
      sponsor_a = @tournament_a.sponsors.create!(
        sponsor_tier: tier_a,
        name: "RLS Sponsor",
        tier: "gold",
        active: true,
        payment_type: "check",
        payment_method: "check",
        payment_status: "paid",
        payment_amount_cents: 0,
        paid_at: 10.minutes.ago
      )
    end

    with_non_owner_role do
      assert_equal true, TenantRls.status(@connection)[:enforced_for_current_role]

      # Cross-org admin B is blocked on all three refund endpoints
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation_a.id}/refund", headers: auth_headers_for(@admin_b), as: :json
      assert_includes [403, 404], response.status

      post "/api/v1/registrations/#{registration_a.id}/refund", headers: auth_headers_for(@admin_b), as: :json
      assert_includes [403, 404], response.status

      post "/api/v1/tournaments/#{@tournament_a.id}/sponsors/#{sponsor_a.id}/refund", headers: auth_headers_for(@admin_b), as: :json
      assert_includes [403, 404], response.status

      # Org A admin succeeds on all three refund endpoints under non-owner RLS
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation_a.id}/refund",
           params: { reason: "rls check" }, headers: auth_headers_for(@admin_a), as: :json
      assert_response :ok, "Donation refund failed under non-owner RLS: #{response.body}"

      post "/api/v1/registrations/#{registration_a.id}/refund",
           params: { reason: "rls check", seen_updated_at: registration_a.updated_at }, headers: auth_headers_for(@admin_a), as: :json
      assert_response :ok, "Registration refund failed under non-owner RLS: #{response.body}"

      post "/api/v1/tournaments/#{@tournament_a.id}/sponsors/#{sponsor_a.id}/refund",
           params: { reason: "rls check" }, headers: auth_headers_for(@admin_a), as: :json
      assert_response :ok, "Sponsor refund with tier fallback failed under non-owner RLS: #{response.body}"
      assert_equal 50_000, JSON.parse(response.body).dig("refund", "amount_cents")
    end
  end

  test "a paid team saved without an amount is refunded at its price, extras included, under non-owner RLS" do
    team = TenantContext.with_platform_access do
      item = @tournament_a.tournament_add_ons.create!(organization: @org_a, name: "Mulligan", price_cents: 2_000, max_quantity_per_order: 5, active: true)
      registration = @tournament_a.registrations.new(
        organization: @org_a, team_name: "Older Team", contact_name: "Sample Captain", contact_email: "older@example.com",
        payment_type: "pay_on_day", payment_method: "cash", payment_status: "paid", registration_status: "confirmed", paid_at: 10.minutes.ago
      )
      registration.save!(validate: false)
      registration.golfer_add_ons.create!(organization: @org_a, tournament: @tournament_a, tournament_add_on: item, quantity: 1, unit_price_cents: 2_000)
      registration.update_columns(payment_amount_cents: nil)
      registration.reload
    end
    price = TenantContext.with_platform_access { team.expected_entry_fee_cents + 2_000 }

    with_non_owner_role do
      post "/api/v1/registrations/#{team.id}/refund", params: { seen_updated_at: team.updated_at }, headers: auth_headers_for(@admin_a), as: :json
      assert_response :ok, response.body
      assert_equal [price, true], response.parsed_body["refund"].values_at("amount_cents", "full_refund")
    end
    assert_operator price, :>=, 14_500
  end

  private

  def with_non_owner_role
    @connection.execute("SET ROLE #{TEST_ROLE}")
    yield
  ensure
    @connection.execute("RESET ROLE")
  end

  def auth_headers_for(user)
    { "Authorization" => "Bearer test_token_#{user.id}" }
  end
end
