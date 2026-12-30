# frozen_string_literal: true

require "test_helper"

class RefundsAndDisputesReconciliationTest < ActionDispatch::IntegrationTest
  setup do
    @prev_platform_secret = ENV["PLATFORM_STRIPE_SECRET_KEY"]
    @prev_platform_pub = ENV["PLATFORM_STRIPE_PUBLISHABLE_KEY"]
    @prev_platform_wh = ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"]
    @prev_app_env = ENV["APP_ENV"]

    ENV["PLATFORM_STRIPE_SECRET_KEY"] = "sk_test_platform_golf6"
    ENV["PLATFORM_STRIPE_PUBLISHABLE_KEY"] = "pk_test_platform_golf6"
    ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"] = "whsec_platform_golf6"
    ENV["APP_ENV"] = nil

    @org_a = Organization.create!(
      name: "Harbor Pines Charity",
      slug: "harbor-pines-#{SecureRandom.hex(3)}",
      primary_color: "#1B3A4B",
      settings: {
        "features" => {
          "sponsors" => true,
          "sponsor_checkout" => true,
          "donations" => true,
          "raffle" => true
        }
      }
    )
    @org_a.organization_domains.create!(hostname: "harbor-#{@org_a.slug}.example.com", is_primary: true)
    @org_a.create_organization_payment_config!(
      payment_mode: "platform_collect",
      processor_provider: "stripe",
      test_mode: false,
      platform_fee_flat_cents: 0,
      platform_fee_per_registrant_cents: 0
    )

    @org_b = Organization.create!(
      name: "Coral Ridge Foundation",
      slug: "coral-ridge-#{SecureRandom.hex(3)}",
      primary_color: "#0F766E",
      settings: {
        "features" => {
          "sponsors" => true,
          "sponsor_checkout" => true,
          "donations" => true,
          "raffle" => true
        }
      }
    )
    @org_b.organization_domains.create!(hostname: "coral-#{@org_b.slug}.example.com", is_primary: true)
    @org_b_wh_secret = "whsec_org_b_golf6"
    @org_b_config = @org_b.create_organization_payment_config!(
      payment_mode: "client_processor",
      processor_provider: "stripe",
      test_mode: false,
      encrypted_public_key: "pk_test_org_b_golf6",
      encrypted_secret_key: "sk_test_org_b_golf6",
      encrypted_webhook_secret: @org_b_wh_secret
    )

    @tournament_a = @org_a.tournaments.create!(
      name: "Harbor Pines Invitational 2027",
      slug: "harbor-inv-#{SecureRandom.hex(2)}",
      year: 2027,
      status: "open",
      registration_open: true,
      public_listed: true,
      entry_fee: 15_000,
      max_capacity: 144,
      config: { "team_size" => 2 }
    )

    @tournament_b = @org_b.tournaments.create!(
      name: "Coral Ridge Open 2027",
      slug: "coral-open-#{SecureRandom.hex(2)}",
      year: 2027,
      status: "open",
      registration_open: true,
      public_listed: true,
      entry_fee: 12_000,
      max_capacity: 144
    )

    @admin_a = User.create!(
      email: "org-admin-a-#{SecureRandom.hex(3)}@example.com",
      name: "Org A Admin",
      role: "org_admin",
      clerk_id: "clerk_org_admin_a_#{SecureRandom.hex(4)}"
    )
    @org_a.add_admin(@admin_a)

    @t_admin_a = User.create!(
      email: "t-admin-a-#{SecureRandom.hex(3)}@example.com",
      name: "Org A Tournament Admin",
      role: "tournament_admin",
      clerk_id: "clerk_t_admin_a_#{SecureRandom.hex(4)}"
    )
    TournamentAssignment.create!(tournament: @tournament_a, user: @t_admin_a)

    @volunteer_a = User.create!(
      email: "vol-a-#{SecureRandom.hex(3)}@example.com",
      name: "Org A Volunteer",
      role: "tournament_admin",
      clerk_id: "clerk_vol_a_#{SecureRandom.hex(4)}"
    )
    @org_a.add_member(@volunteer_a, role: "volunteer")

    @admin_b = User.create!(
      email: "org-admin-b-#{SecureRandom.hex(3)}@example.com",
      name: "Org B Admin",
      role: "org_admin",
      clerk_id: "clerk_org_admin_b_#{SecureRandom.hex(4)}"
    )
    @org_b.add_admin(@admin_b)
  end

  teardown do
    ENV["PLATFORM_STRIPE_SECRET_KEY"] = @prev_platform_secret
    ENV["PLATFORM_STRIPE_PUBLISHABLE_KEY"] = @prev_platform_pub
    ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"] = @prev_platform_wh
    ENV["APP_ENV"] = @prev_app_env
  end

  # ---------------------------------------------------------------------------
  # 1. Donation refund webhooks: full, partial, duplicate, reversed, out-of-order
  # ---------------------------------------------------------------------------

  test "donation full charge.refunded hides donor, zeroes public total, updates settlement, and is idempotent on replay" do
    donation = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Elena Cruz",
      donor_email: "elena@example.com",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_don_full_1",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )

    get "/api/v1/tournaments/#{@tournament_a.id}/donations/summary"
    assert_response :ok
    assert_equal 10_000, response.parsed_body["total_raised_cents"]
    assert_equal 1, response.parsed_body["donor_count"]

    payload = {
      id: "evt_don_full_1",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_don_full_1",
          payment_intent: "pi_don_full_1",
          amount: 10_000,
          amount_refunded: 10_000,
          created: Time.current.to_i,
          refunds: {
            data: [{ id: "re_don_full_1", amount: 10_000, status: "succeeded", reason: "requested_by_customer", created: Time.current.to_i }]
          }
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: payload, headers: signed_stripe_headers(payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    donation.reload
    assert_equal "refunded", donation.payment_status
    assert_equal 10_000, donation.refund_amount_cents
    assert_equal 0, donation.tax_deductible_cents
    assert_not_nil donation.refunded_at
    assert_equal "re_don_full_1", donation.stripe_refund_id
    # Update assertions to work with structured stripe_refund_ids map
    assert_equal({ "re_don_full_1" => { "amount" => 10_000, "status" => "succeeded" } }, donation.stripe_refund_ids)
    assert_equal 1, ActivityLog.where(action: "donation_refunded", target_id: donation.id).count

    # Public donor wall & total drop cleanly to 0
    get "/api/v1/tournaments/#{@tournament_a.id}/donations/summary"
    assert_response :ok
    assert_equal 0, response.parsed_body["total_raised_cents"]
    assert_equal 0, response.parsed_body["donor_count"]
    assert_empty response.parsed_body["recent_donations"]

    # Settlement reflects full refund
    settlement = Settlements::Calculator.call(@tournament_a)
    assert_equal 10_000, settlement.gross_cents
    assert_equal 10_000, settlement.refund_cents
    assert_equal 0, settlement.net_cents

    # Duplicate replay is completely idempotent (no duplicate ActivityLog)
    post "/api/v1/webhooks/stripe", params: payload, headers: signed_stripe_headers(payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 10_000, donation.reload.refund_amount_cents
    assert_equal 1, ActivityLog.where(action: "donation_refunded", target_id: donation.id).count
  end

  test "donation partial refund lowers public total and donor amount without hiding donor, then second partial completes full refund" do
    donation = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Marco Santos",
      donor_email: "marco@example.com",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_don_partial_1",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )

    partial_payload = {
      id: "evt_don_partial_1",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_don_partial_1",
          payment_intent: "pi_don_partial_1",
          amount: 10_000,
          amount_refunded: 4_000,
          refunds: {
            data: [{ id: "re_don_p1", amount: 4_000, status: "succeeded", created: Time.current.to_i }]
          }
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: partial_payload, headers: signed_stripe_headers(partial_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    donation.reload
    assert_equal "paid", donation.payment_status
    assert_equal 4_000, donation.refund_amount_cents
    assert_equal 6_000, donation.tax_deductible_cents
    assert donation.partially_refunded?

    get "/api/v1/tournaments/#{@tournament_a.id}/donations/summary"
    assert_response :ok
    assert_equal 6_000, response.parsed_body["total_raised_cents"]
    assert_equal 1, response.parsed_body["donor_count"]
    assert_equal 6_000, response.parsed_body["recent_donations"].first["amount_cents"]
    assert_equal "Marco Santos", response.parsed_body["recent_donations"].first["display_name"]

    # Second partial refund via refund.updated brings cumulative to 10_000 -> refunded
    second_refund_payload = {
      id: "evt_don_partial_2",
      type: "refund.updated",
      livemode: false,
      data: {
        object: {
          id: "re_don_p2",
          payment_intent: "pi_don_partial_1",
          amount: 6_000,
          status: "succeeded",
          created: Time.current.to_i
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: second_refund_payload, headers: signed_stripe_headers(second_refund_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    donation.reload
    assert_equal "refunded", donation.payment_status
    assert_equal 10_000, donation.refund_amount_cents
    assert_equal 0, donation.tax_deductible_cents

    # Stale smaller charge.refunded arriving late MUST NOT regress refund_amount_cents
    post "/api/v1/webhooks/stripe", params: partial_payload, headers: signed_stripe_headers(partial_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "refunded", donation.reload.payment_status
    assert_equal 10_000, donation.refund_amount_cents

    # Failed/canceled refund.updated reverses re_don_p2 -> back to paid with $60 net
    failed_payload = {
      id: "evt_don_partial_2_failed",
      type: "refund.updated",
      livemode: false,
      data: {
        object: {
          id: "re_don_p2",
          payment_intent: "pi_don_partial_1",
          amount: 6_000,
          status: "failed",
          created: Time.current.to_i
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: failed_payload, headers: signed_stripe_headers(failed_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    donation.reload
    assert_equal "paid", donation.payment_status
    assert_equal 4_000, donation.refund_amount_cents
    assert_equal 6_000, donation.tax_deductible_cents
  end

  test "out-of-order charge.refunded before checkout.session.completed is never overwritten back to paid" do
    donation = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Out Of Order Donor",
      donor_email: "ooo@example.com",
      amount_cents: 5_000,
      payment_type: "stripe",
      payment_status: "pending",
      stripe_checkout_session_id: "cs_ooo_1"
    )

    # 1) charge.refunded arrives FIRST (no stripe_payment_intent_id saved yet, matched via metadata)
    refund_payload = {
      id: "evt_ooo_refund",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_ooo_1",
          payment_intent: "pi_ooo_1",
          amount: 5_000,
          amount_refunded: 5_000,
          metadata: {
            organization_id: @org_a.id.to_s,
            tournament_id: @tournament_a.id.to_s,
            donation_id: donation.id.to_s,
            item_type: "donation"
          },
          refunds: {
            data: [{ id: "re_ooo_1", amount: 5_000, status: "succeeded", created: Time.current.to_i }]
          }
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: refund_payload, headers: signed_stripe_headers(refund_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "refunded", donation.reload.payment_status
    assert_equal "pi_ooo_1", donation.stripe_payment_intent_id

    # 2) Delayed checkout.session.completed arrives AFTER refund
    checkout_payload = {
      id: "evt_ooo_checkout",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_ooo_1",
          payment_status: "paid",
          payment_intent: "pi_ooo_1",
          amount_total: 5_000,
          metadata: {
            organization_id: @org_a.id.to_s,
            tournament_id: @tournament_a.id.to_s,
            donation_id: donation.id.to_s,
            item_type: "donation"
          }
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: checkout_payload, headers: signed_stripe_headers(checkout_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    donation.reload
    assert_equal "refunded", donation.payment_status
    assert_equal 5_000, donation.refund_amount_cents
    assert_not_nil donation.paid_at
  end

  # ---------------------------------------------------------------------------
  # 2. Admin donation refund: RBAC + zero double-counting with webhook replay
  # ---------------------------------------------------------------------------

  test "admin donation refund enforces org_admin RBAC, calls StripeAdapter, and never double-counts on webhook replay" do
    donation = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Ana Reyes",
      donor_email: "ana@example.com",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_admin_don_1",
      stripe_account_origin: "platform_test",
      paid_at: 30.minutes.ago
    )

    # Volunteer -> 403
    stub_clerk_user(@volunteer_a) do
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation.id}/refund",
           params: { amount_cents: 4_000 },
           headers: auth_headers_for(@volunteer_a),
           as: :json
      assert_response :forbidden
    end

    # Tournament admin (not org_admin) -> 403
    stub_clerk_user(@t_admin_a) do
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation.id}/refund",
           params: { amount_cents: 4_000 },
           headers: auth_headers_for(@t_admin_a),
           as: :json
      assert_response :forbidden
    end

    # Cross-org admin -> 403 or 404
    stub_clerk_user(@admin_b) do
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation.id}/refund",
           params: { amount_cents: 4_000 },
           headers: auth_headers_for(@admin_b),
           as: :json
      assert_includes [403, 404], response.status
    end

    # Org admin partial refund ($40 of $100)
    captured_args = nil
    fake_refund = Struct.new(:id, :amount, :status).new("re_admin_don_1", 4_000, "succeeded")
    with_singleton_method(Stripe::Refund, :create, ->(params, opts = {}) { captured_args = [params, opts]; fake_refund }) do
      stub_clerk_user(@admin_a) do
        post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation.id}/refund",
             params: { amount_cents: 4_000, reason: "requested_by_customer" },
             headers: auth_headers_for(@admin_a),
             as: :json
        assert_response :ok
      end
    end

    assert_equal "pi_admin_don_1", captured_args[0][:payment_intent]
    assert_equal 4_000, captured_args[0][:amount]
    assert_equal "sk_test_platform_golf6", captured_args[1][:api_key]
    assert_not_nil captured_args[1][:idempotency_key]

    donation.reload
    assert_equal "paid", donation.payment_status
    assert_equal 4_000, donation.refund_amount_cents
    assert_equal 6_000, donation.tax_deductible_cents
    assert_equal @admin_a.id, donation.refunded_by_id
    assert_equal({ "re_admin_don_1" => { "amount" => 4_000, "status" => "succeeded" } }, donation.stripe_refund_ids)
    assert_equal 1, ActivityLog.where(action: "donation_refunded", target_id: donation.id).count

    # Stripe fires BOTH charge.refunded AND refund.updated for the SAME refund ID -> ZERO double-counting!
    wh_charge = {
      id: "evt_admin_don_wh_charge",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_admin_don_1",
          payment_intent: "pi_admin_don_1",
          amount: 10_000,
          amount_refunded: 4_000,
          refunds: { data: [{ id: "re_admin_don_1", amount: 4_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    wh_refund = {
      id: "evt_admin_don_wh_refund",
      type: "refund.updated",
      livemode: false,
      data: {
        object: {
          id: "re_admin_don_1",
          payment_intent: "pi_admin_don_1",
          amount: 4_000,
          status: "succeeded",
          created: Time.current.to_i
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: wh_charge, headers: signed_stripe_headers(wh_charge, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    post "/api/v1/webhooks/stripe", params: wh_refund, headers: signed_stripe_headers(wh_refund, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    donation.reload
    assert_equal 4_000, donation.refund_amount_cents
    assert_equal 6_000, donation.tax_deductible_cents
    assert_equal 1, ActivityLog.where(action: "donation_refunded", target_id: donation.id).count

    # Second admin refund for the remaining $60 completes full refund
    fake_refund_2 = Struct.new(:id, :amount, :status).new("re_admin_don_2", 6_000, "succeeded")
    with_singleton_method(Stripe::Refund, :create, ->(_params, _opts = {}) { fake_refund_2 }) do
      stub_clerk_user(@admin_a) do
        post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation.id}/refund",
             params: { reason: "donor changed mind" },
             headers: auth_headers_for(@admin_a),
             as: :json
        assert_response :ok
        assert_equal true, response.parsed_body.dig("refund", "full_refund")
      end
    end

    donation.reload
    assert_equal "refunded", donation.payment_status
    assert_equal 10_000, donation.refund_amount_cents
    assert_equal 0, donation.refundable_cents
  end

  test "admin can refund offline cash donation and updates admin totals cleanly" do
    donation = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Cash Donor",
      amount_cents: 5_000,
      payment_type: "cash",
      payment_method: "cash",
      payment_status: "paid",
      paid_at: 10.minutes.ago
    )

    stub_clerk_user(@admin_a) do
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation.id}/refund",
           params: { reason: "Returned cash at check-in" },
           headers: auth_headers_for(@admin_a),
           as: :json
      assert_response :ok
    end

    donation.reload
    assert_equal "refunded", donation.payment_status
    assert_equal 5_000, donation.refund_amount_cents
    assert_equal 0, donation.tax_deductible_cents
  end

  # ---------------------------------------------------------------------------
  # 3. Disputes: created, updated, closed (won & lost) + settlement reporting
  # ---------------------------------------------------------------------------

  test "donation disputes hide donor and hold funds out of settlement until won, and stay disputed when lost" do
    don_won = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Dispute Won Donor",
      amount_cents: 8_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_disp_won",
      stripe_account_origin: "platform_test",
      paid_at: 2.hours.ago
    )
    don_lost = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Dispute Lost Donor",
      amount_cents: 5_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_disp_lost",
      stripe_account_origin: "platform_test",
      paid_at: 2.hours.ago
    )

    # Open both disputes
    [
      ["dp_won_1", "pi_disp_won", 8_000],
      ["dp_lost_1", "pi_disp_lost", 5_000]
    ].each do |dp_id, pi, amt|
      payload = {
        id: "evt_open_#{dp_id}",
        type: "charge.dispute.created",
        livemode: false,
        data: { object: { id: dp_id, payment_intent: pi, amount: amt, status: "needs_response", reason: "fraudulent", created: Time.current.to_i } }
      }.to_json
      post "/api/v1/webhooks/stripe", params: payload, headers: signed_stripe_headers(payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
      assert_response :ok
    end

    assert_equal "disputed", don_won.reload.payment_status
    assert_equal "disputed", don_lost.reload.payment_status

    # Public total is $0 while both are disputed, settlement reports 2 disputes ($130) and $0 proceeds
    get "/api/v1/tournaments/#{@tournament_a.id}/donations/summary"
    assert_response :ok
    assert_equal 0, response.parsed_body["total_raised_cents"]

    settlement = Settlements::Calculator.call(@tournament_a)
    assert_equal 0, settlement.gross_cents
    assert_equal 2, settlement.breakdown_json.dig("disputes", "count")
    assert_equal 13_000, settlement.breakdown_json.dig("disputes", "amount_cents")

    # Close first dispute as WON -> restored to paid
    won_payload = {
      id: "evt_close_won",
      type: "charge.dispute.closed",
      livemode: false,
      data: { object: { id: "dp_won_1", payment_intent: "pi_disp_won", amount: 8_000, status: "won", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: won_payload, headers: signed_stripe_headers(won_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    assert_equal "paid", don_won.reload.payment_status
    assert_equal "won", don_won.dispute_status

    # Close second dispute as LOST -> remains disputed
    lost_payload = {
      id: "evt_close_lost",
      type: "charge.dispute.closed",
      livemode: false,
      data: { object: { id: "dp_lost_1", payment_intent: "pi_disp_lost", amount: 5_000, status: "lost", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: lost_payload, headers: signed_stripe_headers(lost_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    assert_equal "disputed", don_lost.reload.payment_status
    assert_equal "lost", don_lost.dispute_status

    get "/api/v1/tournaments/#{@tournament_a.id}/donations/summary"
    assert_response :ok
    assert_equal 8_000, response.parsed_body["total_raised_cents"]
    assert_equal 1, response.parsed_body["donor_count"]
  end

  # ---------------------------------------------------------------------------
  # 4. All other 4 money objects: Golfer, Registration, Sponsor, RaffleTicket
  # ---------------------------------------------------------------------------

  test "golfer with bridged registration reconciles charge.refunded, clears group, refunds comp tickets, and syncs bridged pair" do
    group = @tournament_a.groups.create!(group_number: 1, hole_number: 1)
    golfer = @tournament_a.golfers.create!(
      name: "Ben Castro",
      email: "ben@example.com",
      phone: "+16715550101",
      payment_type: "stripe",
      payment_status: "paid",
      registration_status: "confirmed",
      payment_amount_cents: 15_000,
      stripe_payment_intent_id: "pi_golfer_1",
      stripe_account_origin: "platform_test",
      group: group,
      position: 1,
      waiver_accepted_at: Time.current,
      team_category: "Male",
      paid_at: 1.hour.ago
    )
    bridged_reg = @tournament_a.registrations.new(
      organization: @org_a,
      golfer: golfer,
      team_name: "Ben Castro",
      contact_name: "Ben Castro",
      contact_email: "ben@example.com",
      payment_type: "stripe",
      payment_status: "paid",
      registration_status: "confirmed",
      payment_amount_cents: 15_000,
      stripe_payment_intent_id: "pi_golfer_1",
      stripe_account_origin: "platform_test",
      group: group
    )
    bridged_reg.save!(validate: false)
    comp_ticket = @tournament_a.raffle_tickets.create!(
      golfer: golfer,
      ticket_number: 101,
      purchaser_name: "Ben Castro",
      purchaser_email: "ben@example.com",
      price_cents: 0,
      payment_status: "paid"
    )

    payload = {
      id: "evt_golfer_full_refund",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_golfer_1",
          payment_intent: "pi_golfer_1",
          amount: 15_000,
          amount_refunded: 15_000,
          refunds: { data: [{ id: "re_golfer_1", amount: 15_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json

    post "/api/v1/webhooks/stripe", params: payload, headers: signed_stripe_headers(payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    golfer.reload
    bridged_reg.reload
    comp_ticket.reload

    assert_equal "refunded", golfer.payment_status
    assert_equal "cancelled", golfer.registration_status
    assert_nil golfer.group_id
    assert_equal 15_000, golfer.refund_amount_cents
    assert_equal "refunded", bridged_reg.payment_status
    assert_equal "cancelled", bridged_reg.registration_status
    assert_nil bridged_reg.group_id
    assert_equal "refunded", comp_ticket.payment_status
    # Single ActivityLog (bridged registration deduplicated)
    assert_equal 1, ActivityLog.where(action: "golfer_refunded", target_id: golfer.id).count
    assert_equal 0, ActivityLog.where(action: "registration_refunded", target_id: bridged_reg.id).count
  end

  test "standalone registration admin refund + webhook replay zero double-count, and dispute lifecycle" do
    reg = @tournament_a.registrations.create!(
      organization: @org_a,
      team_name: "Team Marianas",
      contact_name: "Chris Blas",
      contact_email: "chris@example.com",
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      registration_status: "confirmed",
      payment_amount_cents: 30_000,
      stripe_payment_intent_id: "pi_reg_1",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago,
      team_members_attributes: [
        { name: "Chris Blas", email: "chris@example.com", phone: "+16715550102", position: 1, is_captain: true },
        { name: "David Cruz", email: "david@example.com", phone: "+16715550103", position: 2, is_captain: false },
        { name: "Eric Flores", email: "eric@example.com", phone: "+16715550104", position: 3, is_captain: false },
        { name: "Frank Taitano", email: "frank@example.com", phone: "+16715550105", position: 4, is_captain: false }
      ]
    )
    comp_ticket = @tournament_a.raffle_tickets.create!(
      registration: reg,
      ticket_number: 201,
      purchaser_name: "Chris Blas",
      purchaser_email: "chris@example.com",
      price_cents: 0,
      payment_status: "paid"
    )

    # Volunteer blocked (403)
    stub_clerk_user(@volunteer_a) do
      post "/api/v1/registrations/#{reg.id}/refund", params: { amount_cents: 10_000 }, headers: auth_headers_for(@volunteer_a), as: :json
      assert_response :forbidden
    end

    # Org admin partial refund ($100 of $300) keeps registration confirmed
    fake_ref_1 = Struct.new(:id, :amount, :status).new("re_reg_1", 10_000, "succeeded")
    with_singleton_method(Stripe::Refund, :create, ->(_params, _opts = {}) { fake_ref_1 }) do
      stub_clerk_user(@admin_a) do
        post "/api/v1/registrations/#{reg.id}/refund", params: { amount_cents: 10_000, reason: "one player dropped", seen_updated_at: reg.reload.updated_at }, headers: auth_headers_for(@admin_a), as: :json
        assert_response :ok
      end
    end

    reg.reload
    assert_equal "paid", reg.payment_status
    assert_equal "confirmed", reg.registration_status
    assert_equal 10_000, reg.refund_amount_cents
    assert_equal "paid", comp_ticket.reload.payment_status

    # Webhook replay of same refund ID -> zero double-count
    wh_payload = {
      id: "evt_reg_wh_1",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_reg_1",
          payment_intent: "pi_reg_1",
          amount: 30_000,
          amount_refunded: 10_000,
          refunds: { data: [{ id: "re_reg_1", amount: 10_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: wh_payload, headers: signed_stripe_headers(wh_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 10_000, reg.reload.refund_amount_cents

    # Remaining $200 refund via webhook cancels registration & refunds complimentary ticket
    wh_full = {
      id: "evt_reg_wh_2",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_reg_1",
          payment_intent: "pi_reg_1",
          amount: 30_000,
          amount_refunded: 30_000,
          refunds: {
            data: [
              { id: "re_reg_1", amount: 10_000, status: "succeeded", created: Time.current.to_i },
              { id: "re_reg_2", amount: 20_000, status: "succeeded", created: Time.current.to_i }
            ]
          }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: wh_full, headers: signed_stripe_headers(wh_full, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    reg.reload
    assert_equal "refunded", reg.payment_status
    assert_equal "cancelled", reg.registration_status
    assert_equal 30_000, reg.refund_amount_cents
    assert_equal "refunded", comp_ticket.reload.payment_status
  end

  test "sponsor full refund and dispute deactivate sponsor from public wall, and won dispute restores active" do
    tier = @tournament_a.sponsor_tiers.create!(
      organization: @org_a,
      key: "gold",
      label: "Gold Sponsor",
      price_cents: 100_000,
      max_quantity: 2
    )
    sponsor_refund = @tournament_a.sponsors.create!(
      sponsor_tier: tier,
      name: "Pacific Marine Co",
      tier: "gold",
      active: true,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      payment_amount_cents: 100_000,
      stripe_payment_intent_id: "pi_spon_ref",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )
    sponsor_disp = @tournament_a.sponsors.create!(
      sponsor_tier: tier,
      name: "Island Builders LLC",
      tier: "gold",
      active: true,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      payment_amount_cents: 100_000,
      stripe_payment_intent_id: "pi_spon_disp",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )

    # Admin full refund deactivates sponsor
    fake_ref = Struct.new(:id, :amount, :status).new("re_spon_1", 100_000, "succeeded")
    with_singleton_method(Stripe::Refund, :create, ->(_params, _opts = {}) { fake_ref }) do
      stub_clerk_user(@admin_a) do
        post "/api/v1/tournaments/#{@tournament_a.id}/sponsors/#{sponsor_refund.id}/refund",
             params: { reason: "sponsor withdrew" },
             headers: auth_headers_for(@admin_a),
             as: :json
        assert_response :ok
      end
    end

    sponsor_refund.reload
    assert_equal "refunded", sponsor_refund.payment_status
    assert_equal false, sponsor_refund.active
    assert_equal 100_000, sponsor_refund.refund_amount_cents

    # Dispute deactivates second sponsor, then won dispute reactivates
    open_disp = {
      id: "evt_spon_disp_open",
      type: "charge.dispute.created",
      livemode: false,
      data: { object: { id: "dp_spon_1", payment_intent: "pi_spon_disp", amount: 100_000, status: "needs_response", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: open_disp, headers: signed_stripe_headers(open_disp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "disputed", sponsor_disp.reload.payment_status
    assert_equal false, sponsor_disp.active

    won_disp = {
      id: "evt_spon_disp_won",
      type: "charge.dispute.closed",
      livemode: false,
      data: { object: { id: "dp_spon_1", payment_intent: "pi_spon_disp", amount: 100_000, status: "won", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: won_disp, headers: signed_stripe_headers(won_disp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", sponsor_disp.reload.payment_status
    assert_equal true, sponsor_disp.active
  end

  test "raffle ticket batch reconciles charge.refunded, refund reversal, and dispute lifecycle" do
    t1 = @tournament_a.raffle_tickets.create!(
      ticket_number: 301,
      purchaser_name: "Raffle Buyer",
      purchaser_email: "raffle@example.com",
      price_cents: 1_000,
      payment_status: "paid",
      stripe_payment_intent_id: "pi_raffle_batch_1",
      stripe_account_origin: "platform_test",
      purchased_at: 1.hour.ago
    )
    t2 = @tournament_a.raffle_tickets.create!(
      ticket_number: 302,
      purchaser_name: "Raffle Buyer",
      purchaser_email: "raffle@example.com",
      price_cents: 1_000,
      payment_status: "paid",
      stripe_payment_intent_id: "pi_raffle_batch_1",
      stripe_account_origin: "platform_test",
      purchased_at: 1.hour.ago
    )

    assert_equal 2, @tournament_a.raffle_tickets.eligible_for_draw.where(id: [t1.id, t2.id]).count

    # Full refund removes both tickets from draw eligibility and shows in settlement
    refund_payload = {
      id: "evt_raffle_refund",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_raffle_1",
          payment_intent: "pi_raffle_batch_1",
          amount: 2_000,
          amount_refunded: 2_000,
          refunds: { data: [{ id: "re_raffle_1", amount: 2_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: refund_payload, headers: signed_stripe_headers(refund_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    assert_equal %w[refunded refunded], [t1.reload.payment_status, t2.reload.payment_status]
    assert_equal 0, @tournament_a.raffle_tickets.eligible_for_draw.where(id: [t1.id, t2.id]).count

    settlement = Settlements::Calculator.call(@tournament_a)
    assert_equal 2_000, settlement.breakdown_json.dig("raffle", "refund_cents")

    # Failed refund.updated restores tickets to paid & draw-eligible
    reverse_payload = {
      id: "evt_raffle_refund_failed",
      type: "refund.updated",
      livemode: false,
      data: {
        object: {
          id: "re_raffle_1",
          payment_intent: "pi_raffle_batch_1",
          amount: 2_000,
          status: "failed",
          created: Time.current.to_i
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: reverse_payload, headers: signed_stripe_headers(reverse_payload, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal %w[paid paid], [t1.reload.payment_status, t2.reload.payment_status]
    assert_equal 2, @tournament_a.raffle_tickets.eligible_for_draw.where(id: [t1.id, t2.id]).count

    # Dispute excludes tickets from draw, then won dispute restores
    disp_open = {
      id: "evt_raffle_disp_open",
      type: "charge.dispute.created",
      livemode: false,
      data: { object: { id: "dp_raffle_1", payment_intent: "pi_raffle_batch_1", amount: 2_000, status: "needs_response", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: disp_open, headers: signed_stripe_headers(disp_open, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal %w[disputed disputed], [t1.reload.payment_status, t2.reload.payment_status]
    assert_equal 0, @tournament_a.raffle_tickets.eligible_for_draw.where(id: [t1.id, t2.id]).count

    disp_won = {
      id: "evt_raffle_disp_won",
      type: "charge.dispute.closed",
      livemode: false,
      data: { object: { id: "dp_raffle_1", payment_intent: "pi_raffle_batch_1", amount: 2_000, status: "won", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: disp_won, headers: signed_stripe_headers(disp_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal %w[paid paid], [t1.reload.payment_status, t2.reload.payment_status]
    assert_equal 2, @tournament_a.raffle_tickets.eligible_for_draw.where(id: [t1.id, t2.id]).count
  end

  # ---------------------------------------------------------------------------
  # 5. Cross-tenant & RLS isolation between platform_collect & client_processor
  # ---------------------------------------------------------------------------

  test "client_processor webhook for org B cannot refund or dispute org A records, and platform webhook ignores org B records" do
    don_a = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Org A Protected Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_cross_a",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )
    don_b = @tournament_b.donations.create!(
      organization: @org_b,
      donor_name: "Org B Client Processor Donor",
      amount_cents: 7_500,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_cross_b",
      stripe_account_origin: "client_processor:#{@org_b.id}",
      paid_at: 1.hour.ago
    )

    # Org B's client_processor webhook attempts to refund Org A's donation
    attack_payload = {
      id: "evt_cross_attack_1",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_cross_a",
          payment_intent: "pi_cross_a",
          amount: 10_000,
          amount_refunded: 10_000,
          metadata: { donation_id: don_a.id.to_s, organization_id: @org_a.id.to_s },
          refunds: { data: [{ id: "re_cross_attack", amount: 10_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe/orgs/#{@org_b_config.webhook_endpoint_token}",
         params: attack_payload,
         headers: signed_stripe_headers(attack_payload, @org_b_wh_secret)
    assert_response :ok
    assert_equal "paid", don_a.reload.payment_status
    assert_equal 0, don_a.refund_amount_cents

    # Platform webhook attempts to refund Org B's client_processor donation -> ignored
    platform_wrong_mode = {
      id: "evt_cross_attack_2",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_cross_b",
          payment_intent: "pi_cross_b",
          amount: 7_500,
          amount_refunded: 7_500,
          refunds: { data: [{ id: "re_cross_b_wrong", amount: 7_500, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe",
         params: platform_wrong_mode,
         headers: signed_stripe_headers(platform_wrong_mode, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", don_b.reload.payment_status
    assert_equal 0, don_b.refund_amount_cents

    # Org B's OWN client_processor webhook DOES reconcile Org B's donation cleanly
    post "/api/v1/webhooks/stripe/orgs/#{@org_b_config.webhook_endpoint_token}",
         params: platform_wrong_mode,
         headers: signed_stripe_headers(platform_wrong_mode, @org_b_wh_secret)
    assert_response :ok
    assert_equal "refunded", don_b.reload.payment_status
    assert_equal 7_500, don_b.refund_amount_cents
  end

  # ---------------------------------------------------------------------------
  # 6. Money & concurrency edge-case regressions (Sol review findings B1–B7, M1)
  # ---------------------------------------------------------------------------

  test "B1 & M1: charge-only webhook without refunds list + admin refund never double-counts, refund.failed tombstones against stale replay, and refunded_at avoids charge.created" do
    old_charge_time = 30.days.ago.to_i
    donation = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Race Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_race_1",
      stripe_account_origin: "platform_test",
      paid_at: 30.days.ago
    )

    # 1) charge.refunded arrives FIRST with NO embedded refunds.data list
    charge_only = {
      id: "evt_charge_only_1",
      type: "charge.refunded",
      livemode: false,
      data: { object: { id: "ch_race_1", payment_intent: "pi_race_1", amount: 10_000, amount_refunded: 4_000, created: old_charge_time } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: charge_only, headers: signed_stripe_headers(charge_only, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    donation.reload
    assert_equal 4_000, donation.refund_amount_cents
    # M1: refunded_at must NOT be 30 days ago (charge.created)
    assert donation.refunded_at > 1.hour.ago, "Expected refunded_at near Time.current, got #{donation.refunded_at}"

    # 2) Admin refund persists the SAME $40 refund ID -> MUST stay $40 (never $80!)
    Payments::StripeReconciler.apply_admin_refund!(
      record: donation,
      amount_cents: 4_000,
      admin: @admin_a,
      refund_id: "re_race_1",
      refund_status: "succeeded",
      reason: "requested_by_customer"
    )
    assert_equal 4_000, donation.reload.refund_amount_cents

    # 3) refund.failed reverses re_race_1 -> back to 0 and tombstoned
    failed_evt = {
      id: "evt_race_failed",
      type: "refund.failed",
      livemode: false,
      data: { object: { id: "re_race_1", payment_intent: "pi_race_1", amount: 4_000, status: "failed", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: failed_evt, headers: signed_stripe_headers(failed_evt, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 0, donation.reload.refund_amount_cents

    # 4) Stale positive refund.updated & charge.refunded CANNOT resurrect tombstoned re_race_1
    stale_ok = {
      id: "evt_race_stale_ok",
      type: "refund.updated",
      livemode: false,
      data: { object: { id: "re_race_1", payment_intent: "pi_race_1", amount: 4_000, status: "succeeded", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: stale_ok, headers: signed_stripe_headers(stale_ok, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 0, donation.reload.refund_amount_cents
  end

  test "B2: admin refund honors stable client Idempotency-Key and rejects failed Stripe refund status without mutating ledger" do
    donation = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Idem Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_idem_1",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )

    seen_keys = []
    failed_stripe = Struct.new(:id, :amount, :status).new("re_idem_fail", 4_000, "failed")
    with_singleton_method(Stripe::Refund, :create, ->(_params, opts = {}) { seen_keys << opts[:idempotency_key]; failed_stripe }) do
      stub_clerk_user(@admin_a) do
        post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{donation.id}/refund",
             params: { amount_cents: 4_000 },
             headers: auth_headers_for(@admin_a).merge("Idempotency-Key" => "op-uuid-123"),
             as: :json
        assert_response :unprocessable_entity
      end
    end

    assert_equal ["donation-refund-#{donation.id}-op-uuid-123"], seen_keys
    assert_equal 0, donation.reload.refund_amount_cents
    assert_equal 0, ActivityLog.where(action: "donation_refunded", target_id: donation.id).count
  end

  test "B3: Golfer#process_refund! after partial refund preserves cumulative total on both golfer and bridged registration" do
    golfer = @tournament_a.golfers.create!(
      name: "Cumul Golfer",
      email: "cumul@example.com",
      phone: "+16715550177",
      payment_type: "stripe",
      payment_status: "paid",
      registration_status: "confirmed",
      payment_amount_cents: 15_000,
      refund_amount_cents: 4_000,
      stripe_refund_ids: { "re_prev_1" => { "amount" => 4_000, "status" => "succeeded" } },
      stripe_payment_intent_id: "pi_cumul_1",
      stripe_account_origin: "platform_test",
      waiver_accepted_at: Time.current,
      team_category: "Male",
      paid_at: 1.hour.ago
    )
    bridged = @tournament_a.registrations.new(
      organization: @org_a,
      golfer: golfer,
      team_name: "Cumul Golfer",
      contact_name: "Cumul Golfer",
      contact_email: "cumul@example.com",
      payment_type: "stripe",
      payment_status: "paid",
      registration_status: "confirmed",
      payment_amount_cents: 15_000,
      refund_amount_cents: 4_000,
      stripe_payment_intent_id: "pi_cumul_1",
      stripe_account_origin: "platform_test"
    )
    bridged.save!(validate: false)

    captured = nil
    fake_rem = Struct.new(:id, :amount, :status).new("re_rem_2", 11_000, "succeeded")
    with_singleton_method(Stripe::Refund, :create, ->(params, _opts = {}) { captured = params; fake_rem }) do
      golfer.process_refund!(admin: @admin_a, reason: "remainder refund")
    end

    assert_equal 11_000, captured[:amount]
    assert_equal 15_000, golfer.reload.refund_amount_cents
    assert_equal "refunded", golfer.payment_status
    assert_equal 15_000, bridged.reload.refund_amount_cents
    assert_equal "refunded", bridged.payment_status
  end

  test "B4: early partial refund on sponsor still allows checkout.session.completed to activate and provision slots, and golfer add-on gross uses charge amount" do
    tier = @tournament_a.sponsor_tiers.create!(
      organization: @org_a,
      key: "silver",
      label: "Silver Sponsor",
      price_cents: 50_000,
      max_quantity: 5,
      included_player_slots: 2
    )
    sponsor = @tournament_a.sponsors.create!(
      sponsor_tier: tier,
      name: "Early Partial Sponsor",
      tier: "silver",
      active: false,
      slot_count: 2,
      payment_type: "stripe",
      payment_status: "pending",
      stripe_checkout_session_id: "cs_spon_early_1"
    )

    # Early partial refund ($100 of $500) arrives before checkout.session.completed
    early_ref = {
      id: "evt_spon_early_ref",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_spon_early_1",
          payment_intent: "pi_spon_early_1",
          amount: 50_000,
          amount_refunded: 10_000,
          metadata: { organization_id: @org_a.id.to_s, sponsor_id: sponsor.id.to_s },
          refunds: { data: [{ id: "re_spon_early_1", amount: 10_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: early_ref, headers: signed_stripe_headers(early_ref, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_nil sponsor.reload.paid_at

    # Now checkout.session.completed arrives -> MUST activate sponsor and provision slots while keeping $100 refund!
    cs_done = {
      id: "evt_spon_early_cs",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_spon_early_1",
          payment_status: "paid",
          payment_intent: "pi_spon_early_1",
          amount_total: 50_000,
          metadata: { organization_id: @org_a.id.to_s, sponsor_id: sponsor.id.to_s, item_type: "sponsorship" }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: cs_done, headers: signed_stripe_headers(cs_done, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    sponsor.reload
    assert_equal "paid", sponsor.payment_status
    assert_equal true, sponsor.active
    assert_equal 10_000, sponsor.refund_amount_cents
    assert_equal 2, sponsor.sponsor_slots.count

    # Golfer with add-ons: $200 charge on $150 entry_fee tournament -> $150 refund is PARTIAL, not full!
    golfer = @tournament_a.golfers.create!(
      name: "Addon Golfer",
      email: "addon@example.com",
      phone: "+16715550188",
      payment_type: "stripe",
      payment_status: "unpaid",
      registration_status: "confirmed",
      waiver_accepted_at: Time.current,
      team_category: "Male"
    )
    addon_ref = {
      id: "evt_addon_ref",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_addon_1",
          payment_intent: "pi_addon_1",
          amount: 20_000,
          amount_refunded: 15_000,
          metadata: { organization_id: @org_a.id.to_s, golfer_id: golfer.id.to_s },
          refunds: { data: [{ id: "re_addon_1", amount: 15_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: addon_ref, headers: signed_stripe_headers(addon_ref, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    golfer.reload
    assert_equal 20_000, golfer.payment_amount_cents
    assert_equal 15_000, golfer.refund_amount_cents
    assert_equal "paid", golfer.payment_status
  end

  test "B5 & B6: dispute terminal guard, partial dispute amount in settlement, and cent-exact raffle partial + multi-refund + single reversal" do
    don = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Partial Dispute Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_pdisp_1",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )

    # Partial dispute ($30 on $100 donation)
    open_dp = {
      id: "evt_pdisp_open",
      type: "charge.dispute.created",
      livemode: false,
      data: { object: { id: "dp_pdisp_1", payment_intent: "pi_pdisp_1", amount: 3_000, status: "needs_response", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: open_dp, headers: signed_stripe_headers(open_dp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 3_000, Settlements::Calculator.call(@tournament_a).breakdown_json.dig("disputes", "amount_cents")

    # Close as won -> late created event MUST NOT reopen it!
    won_dp = {
      id: "evt_pdisp_won",
      type: "charge.dispute.closed",
      livemode: false,
      data: { object: { id: "dp_pdisp_1", payment_intent: "pi_pdisp_1", amount: 3_000, status: "won", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: won_dp, headers: signed_stripe_headers(won_dp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", don.reload.payment_status

    post "/api/v1/webhooks/stripe", params: open_dp, headers: signed_stripe_headers(open_dp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", don.reload.payment_status
    assert_equal "won", don.dispute_status

    # B6: Raffle cent-exact $5 partial refund + two separate $10 refund.updated + single refund failure
    rt1 = @tournament_a.raffle_tickets.create!(ticket_number: 401, purchaser_name: "Batch Buyer", purchaser_email: "rb@example.com", price_cents: 1_000, payment_status: "paid", stripe_payment_intent_id: "pi_rbatch_b6", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago)
    rt2 = @tournament_a.raffle_tickets.create!(ticket_number: 402, purchaser_name: "Batch Buyer", purchaser_email: "rb@example.com", price_cents: 1_000, payment_status: "paid", stripe_payment_intent_id: "pi_rbatch_b6", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago)

    # $5 partial refund via refund.updated -> records exact 500 cents
    r_500 = { id: "evt_rb_500", type: "refund.updated", livemode: false, data: { object: { id: "re_rb_1", payment_intent: "pi_rbatch_b6", amount: 500, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: r_500, headers: signed_stripe_headers(r_500, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 500, rt1.reload.refund_amount_cents + rt2.reload.refund_amount_cents
    assert_equal 500, Settlements::Calculator.call(@tournament_a).breakdown_json.dig("raffle", "refund_cents")

    # Second refund ($15) sums to 2000 -> BOTH tickets refunded
    r_1500 = { id: "evt_rb_1500", type: "refund.updated", livemode: false, data: { object: { id: "re_rb_2", payment_intent: "pi_rbatch_b6", amount: 1_500, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: r_1500, headers: signed_stripe_headers(r_1500, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal %w[refunded refunded], [rt1.reload.payment_status, rt2.reload.payment_status]

    # Opening a dispute on already-refunded raffle tickets does NOT overwrite refunded
    rb_disp = { id: "evt_rb_disp", type: "charge.dispute.created", livemode: false, data: { object: { id: "dp_rb_1", payment_intent: "pi_rbatch_b6", amount: 2_000, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: rb_disp, headers: signed_stripe_headers(rb_disp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal %w[refunded refunded], [rt1.reload.payment_status, rt2.reload.payment_status]

    # Reversing ONLY re_rb_2 leaves re_rb_1 (500 cents) intact and restores tickets to paid
    r_1500_fail = { id: "evt_rb_1500_fail", type: "refund.failed", livemode: false, data: { object: { id: "re_rb_2", payment_intent: "pi_rbatch_b6", amount: 1_500, status: "failed", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: r_1500_fail, headers: signed_stripe_headers(r_1500_fail, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 500, rt1.reload.refund_amount_cents + rt2.reload.refund_amount_cents
    assert_equal %w[paid paid], [rt1.payment_status, rt2.payment_status]
  end

  test "B7: metadata fallback ignores record bound to different payment_intent and platform livemode mismatch is rejected" do
    don = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Bound PI Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_original_bound",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )

    # Wrong PI with matching donation_id in metadata -> MUST be ignored!
    wrong_pi = {
      id: "evt_wrong_pi",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_other_1",
          payment_intent: "pi_other_session",
          amount: 10_000,
          amount_refunded: 10_000,
          metadata: { donation_id: don.id.to_s, organization_id: @org_a.id.to_s },
          refunds: { data: [{ id: "re_wrong_pi", amount: 10_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: wrong_pi, headers: signed_stripe_headers(wrong_pi, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", don.reload.payment_status
    assert_equal 0, don.refund_amount_cents

    # Matching PI but livemode: true (platform_live) against platform_test record -> MUST be ignored!
    wrong_livemode = {
      id: "evt_wrong_live",
      type: "charge.refunded",
      livemode: true,
      data: {
        object: {
          id: "ch_wrong_live",
          payment_intent: "pi_original_bound",
          amount: 10_000,
          amount_refunded: 10_000,
          refunds: { data: [{ id: "re_wrong_live", amount: 10_000, status: "succeeded", created: Time.current.to_i }] }
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: wrong_livemode, headers: signed_stripe_headers(wrong_livemode, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", don.reload.payment_status
    assert_equal 0, don.refund_amount_cents
  end

  test "R2 invariants: anonymous 7000 floor + 3000 + 4000 stays 7000, failure-first tombstones block resurrection, and client Idempotency-Key makes offline and full Stripe retries idempotent" do
    # 1. Anonymous 7000 floor -> re_1 (3000) -> re_2 (4000) MUST stay 7000 -> 7000 -> 7000
    don_floor = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Floor Invariant Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_floor_inv",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )
    evt_7000 = { id: "evt_f7000", type: "charge.refunded", livemode: false, data: { object: { id: "ch_f1", payment_intent: "pi_floor_inv", amount: 10_000, amount_refunded: 7_000 } } }.to_json
    post "/api/v1/webhooks/stripe", params: evt_7000, headers: signed_stripe_headers(evt_7000, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 7_000, don_floor.reload.refund_amount_cents

    evt_3000 = { id: "evt_f3000", type: "refund.updated", livemode: false, data: { object: { id: "re_f1", payment_intent: "pi_floor_inv", amount: 3_000, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: evt_3000, headers: signed_stripe_headers(evt_3000, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 7_000, don_floor.reload.refund_amount_cents, "Resolving first partial ID must not drop cumulative total from 7000 to 4000"

    evt_4000 = { id: "evt_f4000", type: "refund.updated", livemode: false, data: { object: { id: "re_f2", payment_intent: "pi_floor_inv", amount: 4_000, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: evt_4000, headers: signed_stripe_headers(evt_4000, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 7_000, don_floor.reload.refund_amount_cents

    # 2. Failure-first refund.failed on fresh payment with 0 refund MUST persist tombstone and block stale positive delivery
    don_ff = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Failure First Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_ff_1",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )
    ff_fail = { id: "evt_ff_fail", type: "refund.failed", livemode: false, data: { object: { id: "re_ff_1", payment_intent: "pi_ff_1", amount: 4_000, status: "failed", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: ff_fail, headers: signed_stripe_headers(ff_fail, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 0, don_ff.reload.refund_amount_cents

    ff_stale_ok = { id: "evt_ff_stale", type: "refund.updated", livemode: false, data: { object: { id: "re_ff_1", payment_intent: "pi_ff_1", amount: 4_000, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: ff_stale_ok, headers: signed_stripe_headers(ff_stale_ok, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 0, don_ff.reload.refund_amount_cents

    # 3. Offline retry with same Idempotency-Key records once (2000, not 4000), and invalid amount_cents: false returns 422
    don_off = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Offline Retry Donor",
      amount_cents: 10_000,
      payment_type: "cash",
      payment_method: "cash",
      payment_status: "paid",
      paid_at: 1.hour.ago
    )
    stub_clerk_user(@admin_a) do
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{don_off.id}/refund",
           params: { amount_cents: false },
           headers: auth_headers_for(@admin_a),
           as: :json
      assert_response :unprocessable_entity
      assert_equal 0, don_off.reload.refund_amount_cents

      2.times do
        post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{don_off.id}/refund",
             params: { amount_cents: 2_000, reason: "partial cash return" },
             headers: auth_headers_for(@admin_a).merge("Idempotency-Key" => "off-retry-key-1"),
             as: :json
        assert_response :ok
      end
      assert_equal 2_000, don_off.reload.refund_amount_cents
      assert_equal 1, ActivityLog.where(action: "donation_refunded", target_id: don_off.id).count
    end

    # 4. Full Stripe refund retry with same Idempotency-Key returns 200 OK without calling Stripe twice
    don_full_retry = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Full Retry Donor",
      amount_cents: 5_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_full_retry",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )
    stripe_calls = 0
    fake_full = Struct.new(:id, :amount, :status).new("re_full_retry_1", 5_000, "succeeded")
    with_singleton_method(Stripe::Refund, :create, ->(_params, _opts = {}) { stripe_calls += 1; fake_full }) do
      stub_clerk_user(@admin_a) do
        2.times do
          post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{don_full_retry.id}/refund",
               params: { reason: "full refund" },
               headers: auth_headers_for(@admin_a).merge("Idempotency-Key" => "full-retry-key-1"),
               as: :json
          assert_response :ok
        end
      end
    end
    assert_equal 1, stripe_calls
    assert_equal "refunded", don_full_retry.reload.payment_status
    assert_equal 5_000, don_full_retry.refund_amount_cents
  end

  test "R2 raffle invariants: closed-first dispute blocks late created, non-anchor holder stores partial dispute cents, disputed partial refund stays in settlement, and livemode mismatch is rejected" do
    rt_won_first = @tournament_a.raffle_tickets.create!(
      ticket_number: 501, purchaser_name: "Winner Ticket", purchaser_email: "w@example.com",
      price_cents: 1_000, payment_status: "paid", is_winner: true,
      stripe_payment_intent_id: "pi_r2_disp", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    rt_second = @tournament_a.raffle_tickets.create!(
      ticket_number: 502, purchaser_name: "Second Ticket", purchaser_email: "w@example.com",
      price_cents: 1_000, payment_status: "paid", refund_amount_cents: 300,
      stripe_payment_intent_id: "pi_r2_disp", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )

    # Livemode true (platform_live) against platform_test tickets -> rejected!
    wrong_live = { id: "evt_r2_wrong_live", type: "charge.dispute.created", livemode: true, data: { object: { id: "dp_r2_wrong", payment_intent: "pi_r2_disp", amount: 700, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: wrong_live, headers: signed_stripe_headers(wrong_live, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", rt_second.reload.payment_status

    # Partial dispute ($15 on two $10 tickets where ticket 1 is a winner) stores exact 1500 on rt_second and does NOT steal rt_second's 300 refund from unrelated sales!
    open_partial = { id: "evt_r2_open", type: "charge.dispute.created", livemode: false, data: { object: { id: "dp_r2_p1", payment_intent: "pi_r2_disp", amount: 1_500, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: open_partial, headers: signed_stripe_headers(open_partial, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "disputed", rt_second.reload.payment_status
    assert_equal 1_500, rt_second.dispute_amount_cents
    calc = Settlements::Calculator.call(@tournament_a)
    assert_equal 1_500, calc.breakdown_json.dig("disputes", "amount_cents")
    assert_equal 0, calc.breakdown_json.dig("raffle", "gross_cents")
    assert_equal 0, calc.breakdown_json.dig("raffle", "refund_cents")
    assert_equal 0, calc.organizer_proceeds_cents

    # Full refund delivered while ticket is disputed -> later WON dispute MUST restore "refunded" (NOT "paid"!)
    rt_disp_ref = @tournament_a.raffle_tickets.create!(
      ticket_number: 504, purchaser_name: "Disputed Then Refunded", purchaser_email: "dr@example.com",
      price_cents: 1_000, payment_status: "paid",
      stripe_payment_intent_id: "pi_r3_dr", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    dr_open = { id: "evt_r3_dr_open", type: "charge.dispute.created", livemode: false, data: { object: { id: "dp_r3_dr", payment_intent: "pi_r3_dr", amount: 1_000, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: dr_open, headers: signed_stripe_headers(dr_open, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "disputed", rt_disp_ref.reload.payment_status

    dr_ref = { id: "evt_r3_dr_ref", type: "refund.created", livemode: false, data: { object: { id: "re_r3_dr", payment_intent: "pi_r3_dr", amount: 1_000, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: dr_ref, headers: signed_stripe_headers(dr_ref, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 1_000, rt_disp_ref.reload.refund_amount_cents
    assert_equal "disputed", rt_disp_ref.payment_status

    dr_won = { id: "evt_r3_dr_won", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_r3_dr", payment_intent: "pi_r3_dr", amount: 1_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: dr_won, headers: signed_stripe_headers(dr_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "refunded", rt_disp_ref.reload.payment_status
    assert_equal 0, @tournament_a.raffle_tickets.eligible_for_draw.where(id: rt_disp_ref.id).count

    # Unbound raffle ticket (blank stripe_account_origin) is strictly rejected under lock!
    rt_unbound = @tournament_a.raffle_tickets.create!(
      ticket_number: 505, purchaser_name: "Unbound Ticket", purchaser_email: "ub@example.com",
      price_cents: 1_000, payment_status: "paid",
      stripe_payment_intent_id: "pi_r3_unbound", stripe_account_origin: nil, purchased_at: 1.hour.ago
    )
    ub_ref = { id: "evt_r3_ub", type: "refund.created", livemode: false, data: { object: { id: "re_r3_ub", payment_intent: "pi_r3_unbound", amount: 1_000, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: ub_ref, headers: signed_stripe_headers(ub_ref, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", rt_unbound.reload.payment_status
    assert_equal 0, rt_unbound.refund_amount_cents

    # Crash-between-Stripe-and-ops retry: webhook records client_operation_key from refund metadata so full refund retry returns 200 OK!
    don_crash = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Crash Recovery Donor",
      amount_cents: 5_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_r3_crash",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )
    crash_wh = {
      id: "evt_r3_crash_wh",
      type: "refund.created",
      livemode: false,
      data: { object: { id: "re_r3_crash", payment_intent: "pi_r3_crash", amount: 5_000, status: "succeeded", reason: "requested_by_customer", metadata: { client_operation_key: "crash-op-key-1" }, created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: crash_wh, headers: signed_stripe_headers(crash_wh, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "refunded", don_crash.reload.payment_status

    stub_clerk_user(@admin_a) do
      post "/api/v1/tournaments/#{@tournament_a.id}/donations/#{don_crash.id}/refund",
           params: { reason: "retry after crash" },
           headers: auth_headers_for(@admin_a).merge("Idempotency-Key" => "crash-op-key-1"),
           as: :json
      assert_response :ok
      assert_equal "re_r3_crash", response.parsed_body.dig("refund", "id")
    end
    # HTTP retry itself must backfill admin attribution and reason without duplicating refund or logs!
    assert_equal @admin_a.id, don_crash.reload.refunded_by_id
    assert_equal "retry after crash", don_crash.refund_reason

    # Winner-only single-ticket raffle charge disputed: stays winner, held out of organizer proceeds, reported in disputes, then restored on won!
    t_win_only = @org_a.tournaments.create!(name: "Winner Dispute Test 2027", slug: "win-disp-#{SecureRandom.hex(2)}", year: 2027, status: "open", registration_open: true, public_listed: true, entry_fee: 10_000, max_capacity: 72)
    rt_solo_win = t_win_only.raffle_tickets.create!(
      ticket_number: 601, purchaser_name: "Solo Winner", purchaser_email: "sw@example.com",
      price_cents: 1_000, payment_status: "paid", is_winner: true,
      stripe_payment_intent_id: "pi_solo_win", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    sw_open = { id: "evt_sw_open", type: "charge.dispute.created", livemode: false, data: { object: { id: "dp_sw_1", payment_intent: "pi_solo_win", amount: 1_000, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: sw_open, headers: signed_stripe_headers(sw_open, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal true, rt_solo_win.reload.is_winner
    sw_calc = Settlements::Calculator.call(t_win_only)
    assert_equal 0, sw_calc.gross_cents
    assert_equal 0, sw_calc.organizer_proceeds_cents
    assert_equal 1_000, sw_calc.breakdown_json.dig("disputes", "amount_cents")

    sw_won = { id: "evt_sw_won", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_sw_1", payment_intent: "pi_solo_win", amount: 1_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: sw_won, headers: signed_stripe_headers(sw_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    sw_calc_after = Settlements::Calculator.call(t_win_only)
    assert_equal 1_000, sw_calc_after.gross_cents
    assert_equal 0, sw_calc_after.breakdown_json.dig("disputes", "amount_cents")

    # Partially refunded non-winner anchor + paid winner second ticket -> later dispute STILL holds entire batch & clears on won!
    t_mixed_part = @org_a.tournaments.create!(name: "Mixed Partial Dispute 2027", slug: "mix-pdisp-#{SecureRandom.hex(2)}", year: 2027, status: "open", registration_open: true, public_listed: true, entry_fee: 10_000, max_capacity: 72)
    t_mixed_part.raffle_tickets.create!(
      ticket_number: 701, purchaser_name: "Mixed Anchor", purchaser_email: "ma@example.com",
      price_cents: 1_000, payment_status: "paid", is_winner: false,
      stripe_payment_intent_id: "pi_mix_part", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    rt_mix_win = t_mixed_part.raffle_tickets.create!(
      ticket_number: 702, purchaser_name: "Mixed Winner", purchaser_email: "ma@example.com",
      price_cents: 1_000, payment_status: "paid", is_winner: true,
      stripe_payment_intent_id: "pi_mix_part", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    mp_ref = { id: "evt_mp_ref", type: "refund.created", livemode: false, data: { object: { id: "re_mp_1", payment_intent: "pi_mix_part", amount: 1_000, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: mp_ref, headers: signed_stripe_headers(mp_ref, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    mp_disp = { id: "evt_mp_disp", type: "charge.dispute.created", livemode: false, data: { object: { id: "dp_mp_1", payment_intent: "pi_mix_part", amount: 1_000, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: mp_disp, headers: signed_stripe_headers(mp_disp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal true, rt_mix_win.reload.is_winner
    mp_calc = Settlements::Calculator.call(t_mixed_part)
    assert_equal 0, mp_calc.gross_cents
    assert_equal 0, mp_calc.organizer_proceeds_cents
    assert_equal 1_000, mp_calc.breakdown_json.dig("disputes", "amount_cents")

    mp_won = { id: "evt_mp_won", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_mp_1", payment_intent: "pi_mix_part", amount: 1_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: mp_won, headers: signed_stripe_headers(mp_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    mp_calc_after = Settlements::Calculator.call(t_mixed_part)
    assert_equal 2_000, mp_calc_after.gross_cents
    assert_equal 1_000, mp_calc_after.refund_cents
    assert_equal 0, mp_calc_after.breakdown_json.dig("disputes", "amount_cents")
    assert_equal 1, ActivityLog.where(tournament_id: t_mixed_part.id, action: "payment_dispute_resolved").count

    # Reassignment case: pending $10 refund fails while $10 dispute is open -> dispute.updated moves holder from winner to anchor WITHOUT double-counting!
    t_reassign = @org_a.tournaments.create!(name: "Reassign Dispute 2027", slug: "reas-disp-#{SecureRandom.hex(2)}", year: 2027, status: "open", registration_open: true, public_listed: true, entry_fee: 10_000, max_capacity: 72)
    rt_ra_anchor = t_reassign.raffle_tickets.create!(
      ticket_number: 801, purchaser_name: "RA Anchor", purchaser_email: "ra@example.com",
      price_cents: 1_000, payment_status: "paid", is_winner: false,
      stripe_payment_intent_id: "pi_ra_1", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    rt_ra_win = t_reassign.raffle_tickets.create!(
      ticket_number: 802, purchaser_name: "RA Winner", purchaser_email: "ra@example.com",
      price_cents: 1_000, payment_status: "paid", is_winner: true,
      stripe_payment_intent_id: "pi_ra_1", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    ra_ref = { id: "evt_ra_ref", type: "refund.created", livemode: false, data: { object: { id: "re_ra_1", payment_intent: "pi_ra_1", amount: 1_000, status: "pending", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: ra_ref, headers: signed_stripe_headers(ra_ref, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "refunded", rt_ra_anchor.reload.payment_status

    ra_disp = { id: "evt_ra_disp", type: "charge.dispute.created", livemode: false, data: { object: { id: "dp_ra_1", payment_intent: "pi_ra_1", amount: 1_000, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: ra_disp, headers: signed_stripe_headers(ra_disp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 1_000, rt_ra_win.reload.dispute_amount_cents

    # Pending refund fails -> anchor becomes paid again; next dispute.updated moves holder to anchor and MUST clear winner to 0!
    ra_fail = { id: "evt_ra_fail", type: "refund.failed", livemode: false, data: { object: { id: "re_ra_1", payment_intent: "pi_ra_1", amount: 1_000, status: "failed", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: ra_fail, headers: signed_stripe_headers(ra_fail, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", rt_ra_anchor.reload.payment_status

    ra_upd = { id: "evt_ra_upd", type: "charge.dispute.updated", livemode: false, data: { object: { id: "dp_ra_1", payment_intent: "pi_ra_1", amount: 1_000, status: "under_review", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: ra_upd, headers: signed_stripe_headers(ra_upd, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 1_000, rt_ra_anchor.reload.dispute_amount_cents
    assert_equal 0, rt_ra_win.reload.dispute_amount_cents
    assert_equal 1_000, Settlements::Calculator.call(t_reassign).breakdown_json.dig("disputes", "amount_cents")

    # Late-win transition (lost -> won) on winner-held raffle batch: stale open rejected, late won clears hold & logs once, stale lost rejected.
    t_latewin = @org_a.tournaments.create!(name: "Late Win 2027", slug: "late-win-#{SecureRandom.hex(2)}", year: 2027, status: "open", registration_open: true, public_listed: true, entry_fee: 10_000, max_capacity: 72)
    rt_lw_anchor = t_latewin.raffle_tickets.create!(
      ticket_number: 811, purchaser_name: "LW Anchor", purchaser_email: "lw@example.com",
      price_cents: 1_000, payment_status: "refunded", refund_amount_cents: 1_000, is_winner: false,
      stripe_payment_intent_id: "pi_lw_1", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    rt_lw_win = t_latewin.raffle_tickets.create!(
      ticket_number: 812, purchaser_name: "LW Winner", purchaser_email: "lw@example.com",
      price_cents: 1_000, payment_status: "paid", is_winner: true,
      stripe_payment_intent_id: "pi_lw_1", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    lw_lost = { id: "evt_lw_lost", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_lw_1", payment_intent: "pi_lw_1", amount: 1_000, status: "lost", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: lw_lost, headers: signed_stripe_headers(lw_lost, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "lost", rt_lw_win.reload.dispute_status
    assert_equal 1_000, rt_lw_win.dispute_amount_cents
    assert_equal 0, Settlements::Calculator.call(t_latewin).gross_cents
    assert_equal 1_000, Settlements::Calculator.call(t_latewin).breakdown_json.dig("disputes", "amount_cents")

    # Stale open event after lost MUST be ignored
    lw_stale_open = { id: "evt_lw_stale_open", type: "charge.dispute.updated", livemode: false, data: { object: { id: "dp_lw_1", payment_intent: "pi_lw_1", amount: 1_000, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: lw_stale_open, headers: signed_stripe_headers(lw_stale_open, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "lost", rt_lw_win.reload.dispute_status

    # Non-closing `charge.dispute.updated` carrying `won` after `lost` MUST NOT write `won` without clearing the hold!
    lw_upd_won = { id: "evt_lw_upd_won", type: "charge.dispute.updated", livemode: false, data: { object: { id: "dp_lw_1", payment_intent: "pi_lw_1", amount: 1_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: lw_upd_won, headers: signed_stripe_headers(lw_upd_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "lost", rt_lw_win.reload.dispute_status
    assert_equal 1_000, rt_lw_win.dispute_amount_cents

    # Stripe late win (`charge.dispute.closed` with `won`) MUST clear the hold and release settlement
    lw_won = { id: "evt_lw_won", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_lw_1", payment_intent: "pi_lw_1", amount: 1_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: lw_won, headers: signed_stripe_headers(lw_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "won", rt_lw_win.reload.dispute_status
    assert_equal 0, rt_lw_win.dispute_amount_cents
    assert_equal "won", rt_lw_anchor.reload.dispute_status
    lw_calc_after = Settlements::Calculator.call(t_latewin)
    assert_equal 2_000, lw_calc_after.gross_cents
    assert_equal 1_000, lw_calc_after.refund_cents
    assert_equal 0, lw_calc_after.breakdown_json.dig("disputes", "amount_cents")
    assert_equal 1, ActivityLog.where(tournament_id: t_latewin.id, action: "payment_dispute_resolved").count

    # Stale lost replay after won MUST be ignored
    lw_stale_lost = { id: "evt_lw_stale_lost", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_lw_1", payment_intent: "pi_lw_1", amount: 1_000, status: "lost", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: lw_stale_lost, headers: signed_stripe_headers(lw_stale_lost, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "won", rt_lw_win.reload.dispute_status
    assert_equal 0, rt_lw_win.dispute_amount_cents

    # Same delivery order on single-record Donation: closed(lost) -> updated(won) ignored -> closed(won) clears hold!
    don_lw = @tournament_a.donations.create!(
      organization: @org_a, donor_name: "Late Win Donor", amount_cents: 5_000,
      payment_type: "stripe", payment_method: "stripe", payment_status: "paid",
      stripe_payment_intent_id: "pi_don_lw_1", stripe_account_origin: "platform_test", paid_at: 1.hour.ago
    )
    don_lw_lost = { id: "evt_don_lw_lost", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_don_lw_1", payment_intent: "pi_don_lw_1", amount: 5_000, status: "lost", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: don_lw_lost, headers: signed_stripe_headers(don_lw_lost, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "disputed", don_lw.reload.payment_status
    assert_equal "lost", don_lw.dispute_status
    assert_equal 5_000, don_lw.dispute_amount_cents

    don_lw_upd_won = { id: "evt_don_lw_upd_won", type: "charge.dispute.updated", livemode: false, data: { object: { id: "dp_don_lw_1", payment_intent: "pi_don_lw_1", amount: 5_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: don_lw_upd_won, headers: signed_stripe_headers(don_lw_upd_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "lost", don_lw.reload.dispute_status
    assert_equal 5_000, don_lw.dispute_amount_cents

    don_lw_won = { id: "evt_don_lw_won", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_don_lw_1", payment_intent: "pi_don_lw_1", amount: 5_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: don_lw_won, headers: signed_stripe_headers(don_lw_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", don_lw.reload.payment_status
    assert_equal "won", don_lw.dispute_status
    assert_equal 0, don_lw.dispute_amount_cents

    # Subsequent stale 7000 anonymous snapshot after 3000 tombstone + 4000 valid refund MUST stay 4000 (never 7000!)
    don_post_tomb = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Post Tombstone Donor",
      amount_cents: 10_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_r3_tomb",
      stripe_account_origin: "platform_test",
      paid_at: 1.hour.ago
    )
    t_fail = { id: "evt_r3_tfail", type: "refund.failed", livemode: false, data: { object: { id: "re_r3_t1", payment_intent: "pi_r3_tomb", amount: 3_000, status: "failed", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: t_fail, headers: signed_stripe_headers(t_fail, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    t_stale_anon = { id: "evt_r3_tanon", type: "charge.refunded", livemode: false, data: { object: { id: "ch_r3_t", payment_intent: "pi_r3_tomb", amount: 10_000, amount_refunded: 7_000 } } }.to_json
    post "/api/v1/webhooks/stripe", params: t_stale_anon, headers: signed_stripe_headers(t_stale_anon, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 4_000, don_post_tomb.reload.refund_amount_cents
    t_ok = { id: "evt_r3_tok", type: "refund.created", livemode: false, data: { object: { id: "re_r3_t2", payment_intent: "pi_r3_tomb", amount: 4_000, status: "succeeded", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: t_ok, headers: signed_stripe_headers(t_ok, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal 4_000, don_post_tomb.reload.refund_amount_cents

    # Closed/won delivered FIRST on a fresh raffle batch blocks late created from reopening!
    rt_cf = @tournament_a.raffle_tickets.create!(
      ticket_number: 503, purchaser_name: "Closed First", purchaser_email: "cf@example.com",
      price_cents: 1_000, payment_status: "paid",
      stripe_payment_intent_id: "pi_r2_cf", stripe_account_origin: "platform_test", purchased_at: 1.hour.ago
    )
    cf_won = { id: "evt_r2_cf_won", type: "charge.dispute.closed", livemode: false, data: { object: { id: "dp_r2_cf", payment_intent: "pi_r2_cf", amount: 1_000, status: "won", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: cf_won, headers: signed_stripe_headers(cf_won, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok

    cf_late_open = { id: "evt_r2_cf_open", type: "charge.dispute.created", livemode: false, data: { object: { id: "dp_r2_cf", payment_intent: "pi_r2_cf", amount: 1_000, status: "needs_response", created: Time.current.to_i } } }.to_json
    post "/api/v1/webhooks/stripe", params: cf_late_open, headers: signed_stripe_headers(cf_late_open, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", rt_cf.reload.payment_status
    assert_equal "won", rt_cf.dispute_status
  end

  test "rejects refunds on sponsor-funded registrations and reconciles bound platform webhooks after mode switch to offline" do
    # 1. Sponsor-funded registration (payment_type: "sponsor", payment_amount_cents: nil) cannot be refunded via registration endpoint or reconciler
    sponsor_reg = @tournament_a.registrations.create!(
      organization: @org_a,
      team_name: "Sponsor Comped Team",
      contact_name: "Sponsor Captain",
      contact_email: "sponsor-cap@example.com",
      contact_phone: "+16715550199",
      payment_type: "sponsor",
      payment_status: "paid",
      registration_status: "confirmed",
      payment_amount_cents: nil,
      team_members_attributes: [
        { name: "Sponsor Captain", email: "sponsor-cap@example.com", phone: "+16715550199", position: 1, is_captain: true }
      ]
    )

    stub_clerk_user(@admin_a) do
      post "/api/v1/registrations/#{sponsor_reg.id}/refund",
           params: { reason: "accidental refund", seen_updated_at: sponsor_reg.reload.updated_at },
           headers: auth_headers_for(@admin_a),
           as: :json
      assert_response :unprocessable_entity
      assert_match(/Sponsor-funded registrations cannot be refunded/i, JSON.parse(response.body)["error"])
    end
    assert_equal 0, sponsor_reg.reload.refund_amount_cents.to_i
    assert_equal "paid", sponsor_reg.payment_status

    assert_raises(Payments::StripeReconciler::InvalidRefundError) do
      Payments::StripeReconciler.apply_admin_refund!(
        record: sponsor_reg,
        amount_cents: 10_000,
        admin: @admin_a,
        reason: "direct call guard"
      )
    end
    assert_equal 0, sponsor_reg.reload.refund_amount_cents.to_i

    # Retrying an ALREADY-RECORDED idempotency key on a registration later marked sponsor-funded replays cleanly (200, never 500)
    prior_reg = @tournament_a.registrations.create!(
      organization: @org_a,
      team_name: "Later Sponsor Team",
      contact_name: "Prior Captain",
      contact_email: "prior-cap@example.com",
      contact_phone: "+16715550198",
      payment_type: "offline",
      payment_method: "cash",
      payment_status: "paid",
      registration_status: "confirmed",
      payment_amount_cents: 10_000,
      team_members_attributes: [
        { name: "Prior Captain", email: "prior-cap@example.com", phone: "+16715550198", position: 1, is_captain: true },
        { name: "Prior P2", email: "prior-p2@example.com", phone: "+16715550197", position: 2, is_captain: false },
        { name: "Prior P3", email: "prior-p3@example.com", phone: "+16715550196", position: 3, is_captain: false },
        { name: "Prior P4", email: "prior-p4@example.com", phone: "+16715550195", position: 4, is_captain: false }
      ]
    )
    stub_clerk_user(@admin_a) do
      post "/api/v1/registrations/#{prior_reg.id}/refund",
           params: { amount_cents: 4_000, reason: "partial offline", seen_updated_at: prior_reg.reload.updated_at },
           headers: auth_headers_for(@admin_a).merge("Idempotency-Key" => "reg-sponsor-flip-key"),
           as: :json
      assert_response :ok
    end
    prior_reg.update_column(:payment_type, "sponsor")
    stub_clerk_user(@admin_a) do
      post "/api/v1/registrations/#{prior_reg.id}/refund",
           params: { amount_cents: 4_000, reason: "partial offline" },
           headers: auth_headers_for(@admin_a).merge("Idempotency-Key" => "reg-sponsor-flip-key"),
           as: :json
      assert_response :ok
      assert_equal 4_000, prior_reg.reload.refund_amount_cents
    end

    # 2. Switching org payment_mode from platform_collect to offline MUST still reconcile exact-intent platform-bound webhooks,
    # while rejecting unbound metadata-only webhooks.
    bound_don = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Bound Platform Donor",
      amount_cents: 5_000,
      payment_type: "stripe",
      payment_method: "stripe",
      payment_status: "paid",
      stripe_payment_intent_id: "pi_bound_off_1",
      stripe_account_origin: "platform_test",
      paid_at: 2.days.ago
    )
    unbound_don = @tournament_a.donations.create!(
      organization: @org_a,
      donor_name: "Unbound Offline Donor",
      amount_cents: 5_000,
      payment_type: "offline",
      payment_method: "cash",
      payment_status: "paid",
      stripe_payment_intent_id: nil,
      stripe_account_origin: nil,
      paid_at: 2.days.ago
    )

    @org_a.organization_payment_config.update!(payment_mode: "offline")

    bound_disp = {
      id: "evt_bound_off_disp",
      type: "charge.dispute.created",
      livemode: false,
      data: { object: { id: "dp_bound_off_1", payment_intent: "pi_bound_off_1", amount: 5_000, status: "needs_response", created: Time.current.to_i } }
    }.to_json
    post "/api/v1/webhooks/stripe", params: bound_disp, headers: signed_stripe_headers(bound_disp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "disputed", bound_don.reload.payment_status
    assert_equal "dp_bound_off_1", bound_don.dispute_id
    assert_equal 5_000, bound_don.dispute_amount_cents

    # Unbound metadata-only event on offline org MUST still be rejected
    unbound_disp = {
      id: "evt_unbound_off_disp",
      type: "charge.dispute.created",
      livemode: false,
      data: {
        object: {
          id: "dp_unbound_off_1",
          payment_intent: "pi_unrelated_off",
          amount: 5_000,
          status: "needs_response",
          metadata: { organization_id: @org_a.id.to_s, donation_id: unbound_don.id.to_s },
          created: Time.current.to_i
        }
      }
    }.to_json
    post "/api/v1/webhooks/stripe", params: unbound_disp, headers: signed_stripe_headers(unbound_disp, ENV["PLATFORM_STRIPE_WEBHOOK_SECRET"])
    assert_response :ok
    assert_equal "paid", unbound_don.reload.payment_status
    assert_nil unbound_don.dispute_id
  end

  private

  def auth_headers_for(user)
    { "Authorization" => "Bearer test_token_#{user.id}" }
  end

  def stub_clerk_user(user, &block)
    decoded = { "sub" => user.clerk_id, "email" => user.email, "name" => user.name }
    with_singleton_method(ClerkAuth, :verify, ->(_token) { decoded }, &block)
  end

  def signed_stripe_headers(payload, secret)
    timestamp = Time.current.to_i
    signature = Stripe::Webhook::Signature.compute_signature(Time.at(timestamp), payload, secret)
    {
      "CONTENT_TYPE" => "application/json",
      "HTTP_STRIPE_SIGNATURE" => "t=#{timestamp},v1=#{signature}"
    }
  end

  def with_singleton_method(klass, method_name, replacement)
    original = klass.method(method_name)
    klass.define_singleton_method(method_name, &replacement)
    yield
  ensure
    klass.define_singleton_method(method_name) do |*args, **kwargs, &block|
      original.call(*args, **kwargs, &block)
    end
  end
end
