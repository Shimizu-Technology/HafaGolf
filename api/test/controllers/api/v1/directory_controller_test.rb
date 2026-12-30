# frozen_string_literal: true

require "test_helper"

module Api
  module V1
    class DirectoryControllerTest < ActionDispatch::IntegrationTest
      setup do
        @org = organizations(:org_one)
        @org.organization_domains.find_or_create_by!(hostname: "club-directory.example.test") do |d|
          d.is_primary = true
          d.verified_at = Time.current
        end

        @org_no_host = Organization.create!(
          name: "Hostless Club",
          slug: "hostless-club",
          subscription_status: "active"
        )
      end

      test "returns only explicitly directory_listed public tournaments with an org primary host" do
        open_event = @org.tournaments.create!(
          name: "Island Open 2027",
          slug: "island-open-2027",
          year: 2027,
          status: "open",
          registration_open: true,
          public_listed: true,
          directory_listed: true,
          event_date: "May 10, 2027",
          location_name: "Lagoon Golf Club",
          entry_fee: 15000,
          team_size: 4
        )

        past_event = @org.tournaments.create!(
          name: "Island Open 2025",
          slug: "island-open-2025",
          year: 2025,
          status: "completed",
          registration_open: false,
          public_listed: true,
          directory_listed: true,
          event_date: "May 12, 2025",
          location_name: "Lagoon Golf Club",
          entry_fee: 12500
        )

        # Should be excluded: directory_listed is false (default)
        @org.tournaments.create!(
          name: "Private Invitational",
          slug: "private-invitational",
          year: 2027,
          status: "open",
          registration_open: true,
          public_listed: true,
          directory_listed: false
        )

        # Should be excluded: draft status even if directory_listed is true
        @org.tournaments.create!(
          name: "Draft Classic",
          slug: "draft-classic",
          year: 2028,
          status: "draft",
          public_listed: true,
          directory_listed: true
        )

        # Should be excluded: org has no primary_host
        @org_no_host.tournaments.create!(
          name: "Unrouted Classic",
          slug: "unrouted-classic",
          year: 2027,
          status: "open",
          registration_open: true,
          public_listed: true,
          directory_listed: true
        )

        get "/api/v1/directory/tournaments"

        assert_response :success
        assert_includes response.headers["Cache-Control"], "public"

        body = JSON.parse(response.body)
        upcoming_slugs = body["upcoming"].map { |item| item["slug"] }
        past_slugs = body["past"].map { |item| item["slug"] }

        assert_equal [open_event.slug], upcoming_slugs
        assert_equal [past_event.slug], past_slugs

        card = body["upcoming"].first
        assert_equal "open", card["availability"]
        assert_equal "https://club-directory.example.test/island-open-2027", card["public_url"]
        assert_equal "https://club-directory.example.test/island-open-2027/register", card["register_url"]
        assert_nil card["leaderboard_url"], "Open future event without scores must not expose Scores link"
        assert_equal @org.name, card.dig("organization", "name")
        assert_not card.key?("id"), "Public directory should not expose internal numeric IDs"
        assert_not card.key?("contact_email"), "Public directory should not leak private contact details"
      end

      test "omits external links for unverified custom domains and gates leaderboard_url on in_progress or existing scores" do
        unmigrated_org = Organization.create!(
          name: "Unmigrated Legacy Club",
          slug: "unmigrated-legacy-#{SecureRandom.hex(3)}",
          subscription_status: "active"
        )
        unmigrated_org.organization_domains.create!(
          hostname: "legacy-external.example.test",
          is_primary: true,
          verified_at: nil
        )
        unmigrated_past = unmigrated_org.tournaments.create!(
          name: "Legacy Classic 2026",
          slug: "legacy-classic-2026-#{SecureRandom.hex(3)}",
          year: 2026,
          status: "completed",
          registration_open: false,
          public_listed: true,
          directory_listed: true,
          event_date: "2026-05-02"
        )

        pre_open_event = @org.tournaments.create!(
          name: "Pre-Open Classic 2027",
          slug: "pre-open-classic-2027-#{SecureRandom.hex(3)}",
          year: 2027,
          status: "closed",
          registration_open: false,
          config: { "registration_opens_at" => "2027-03-15", "tentative_date" => true },
          public_listed: true,
          directory_listed: true,
          event_date: (Date.current + 120).iso8601
        )

        live_event = @org.tournaments.create!(
          name: "Live Today Classic",
          slug: "live-today-classic-#{SecureRandom.hex(3)}",
          year: 2027,
          status: "in_progress",
          registration_open: false,
          public_listed: true,
          directory_listed: true,
          event_date: Date.current.iso8601
        )

        scored_past = @org.tournaments.create!(
          name: "Scored Past Classic",
          slug: "scored-past-classic-#{SecureRandom.hex(3)}",
          year: 2026,
          status: "completed",
          registration_open: false,
          public_listed: true,
          directory_listed: true,
          event_date: "2026-06-15"
        )
        group = scored_past.groups.create!(group_number: 1, hole_number: 1)
        golfer = scored_past.golfers.create!(
          name: "Test Scorer",
          email: "scorer@example.test",
          phone: "+16715550199",
          payment_type: "pay_on_day",
          payment_status: "paid",
          registration_status: "confirmed",
          team_category: "Co-Ed",
          waiver_accepted_at: Time.current,
          group: group
        )
        scored_past.scores.create!(group: group, golfer: golfer, hole: 1, strokes: 4, par: 4)

        get "/api/v1/directory/tournaments"
        assert_response :success
        body = JSON.parse(response.body)

        unmigrated_card = body["past"].find { |item| item["slug"] == unmigrated_past.slug }
        assert_not_nil unmigrated_card
        assert_nil unmigrated_card["public_url"], "Unverified external domain must not emit public_url"
        assert_nil unmigrated_card["register_url"]
        assert_nil unmigrated_card["leaderboard_url"]

        pre_open_card = body["upcoming"].find { |item| item["slug"] == pre_open_event.slug }
        assert_equal "coming_soon", pre_open_card["availability"]
        assert_equal "2027-03-15", pre_open_card["registration_opens_at"]
        assert_equal [true, false], pre_open_card.values_at("tentative_date", "tentative_price")
        assert_nil pre_open_card["leaderboard_url"]

        live_card = body["upcoming"].find { |item| item["slug"] == live_event.slug }
        assert_equal "https://club-directory.example.test/#{live_event.slug}/leaderboard", live_card["leaderboard_url"]

        scored_card = body["past"].find { |item| item["slug"] == scored_past.slug }
        assert_equal "https://club-directory.example.test/#{scored_past.slug}/leaderboard", scored_card["leaderboard_url"]
      end

      test "treats unverified subdomains of the platform base domain as live links" do
        prev_admin_origin = ENV["ADMIN_ORIGIN"]
        ENV["ADMIN_ORIGIN"] = "https://golf.example-platform.test"

        managed_org = Organization.create!(
          name: "Managed Subdomain Club",
          slug: "managed-sub-#{SecureRandom.hex(3)}",
          subscription_status: "active"
        )
        managed_domain = managed_org.organization_domains.create!(
          hostname: "alumni.example-platform.test",
          is_primary: true,
          verified_at: nil
        )
        external_domain = @org_no_host.organization_domains.create!(
          hostname: "outside-club.example.org",
          is_primary: true,
          verified_at: nil
        )

        assert managed_domain.platform_managed_host?
        assert managed_domain.public_links_live?
        assert_not external_domain.platform_managed_host?
        assert_not external_domain.public_links_live?
      ensure
        ENV["ADMIN_ORIGIN"] = prev_admin_origin
      end

      test "rejects reserved platform root paths as tournament slugs case-insensitively" do
        %w[privacy PRIVACY terms contact about platform admin].each do |reserved|
          tournament = @org.tournaments.build(
            name: "Reserved Route Event",
            slug: reserved,
            year: 2027,
            status: "draft"
          )
          assert_not tournament.valid?, "Expected slug '#{reserved}' to be rejected"
          assert_includes tournament.errors[:slug].join(" "), "reserved"
        end
      end
    end
  end
end
