# frozen_string_literal: true

require "test_helper"
require Rails.root.join("lib/telemetry_privacy")

class TelemetryPrivacyAndSentryTest < ActiveSupport::TestCase
  FakeRequest = Struct.new(:url, :query_string, :cookies, :data, :headers, :env)
  FakeExceptionValue = Struct.new(:value)
  FakeException = Struct.new(:values)
  FakeBreadcrumb = Struct.new(:message, :data)
  FakeEvent = Struct.new(:request, :tags, :extra, :contexts, :user, :dynamic_sampling_context, :transaction, :message, :breadcrumbs, :exception, :spans)

  test "Sentry remains uninitialized when SENTRY_DSN is unset" do
    assert_nil ENV["SENTRY_DSN"].presence
    assert_not Sentry.initialized?
  end

  test "TelemetryPrivacy scrubs real app token routes, query strings, and PII fields" do
    assert_equal "/api/v1/payment_links/[FILTERED]",
      TelemetryPrivacy.path("/api/v1/payment_links/AbCd1234_-xyz9876543210")
    assert_equal "/api/v1/payment_links/[FILTERED]/checkout",
      TelemetryPrivacy.path("/api/v1/payment_links/AbCd1234_-xyz9876543210/checkout?org=club")
    assert_equal "/api/v1/checkout/session/[FILTERED]",
      TelemetryPrivacy.path("/api/v1/checkout/session/cs_live_a1b2c3d4")
    assert_equal "/api/v1/webhooks/stripe/orgs/[FILTERED]",
      TelemetryPrivacy.path("/api/v1/webhooks/stripe/orgs/wh_secret_123")
    assert_equal "/api/v1/sponsor_access/verify",
      TelemetryPrivacy.path("/api/v1/sponsor_access/verify?token=magic_secret_xyz")
    assert_equal "/api/v1/golfer_auth/verify",
      TelemetryPrivacy.path("/api/v1/golfer_auth/verify?token=magic_secret_xyz")

    scrubbed = TelemetryPrivacy.scrub({
      "authorization" => "Bearer secret",
      "email" => "player@example.test",
      "phone" => "+16715550123",
      "name" => "Avery Lindqvist",
      "sql" => "SELECT * FROM golfers WHERE email = 'player@example.test'",
      "params" => { "contact_name" => "Avery Lindqvist" },
      "url" => "https://api.example.test/api/v1/payment_links/AbCd1234_-xyz/checkout?token=abc",
      "status" => "ok"
    })

    assert_equal "[FILTERED]", scrubbed["authorization"]
    assert_equal "[FILTERED]", scrubbed["email"]
    assert_equal "[FILTERED]", scrubbed["phone"]
    assert_equal "[FILTERED]", scrubbed["name"]
    assert_equal "[FILTERED]", scrubbed["sql"]
    assert_equal "[FILTERED]", scrubbed["params"]
    assert_equal "https://api.example.test/api/v1/payment_links/[FILTERED]/checkout", scrubbed["url"]
    assert_equal "ok", scrubbed["status"]
  end

  test "TelemetryPrivacy redacts emails, phones, and SQL details in free text, breadcrumbs, and events" do
    error_text = "PG::UniqueViolation: Key (email)=(player@example.test) already exists while calling https://api.example.test/api/v1/golfer_auth/verify?token=secret123 for +1 (671) 555-0123 WHERE payment_token = 'tok_live_999'"
    cleaned = TelemetryPrivacy.text(error_text)

    assert_not_includes cleaned, "player@example.test"
    assert_not_includes cleaned, "secret123"
    assert_not_includes cleaned, "555-0123"
    assert_not_includes cleaned, "tok_live_999"
    assert_includes cleaned, "https://api.example.test/api/v1/golfer_auth/verify"

    crumb = FakeBreadcrumb.new(
      "GET /api/v1/payment_links/AbCd1234_-xyz?foo=bar",
      { "url" => "https://api.example.test/api/v1/payment_links/AbCd1234_-xyz/checkout", "sql" => "SELECT * FROM golfers WHERE phone = '6715550123'", "params" => { "name" => "Avery" } }
    )
    TelemetryPrivacy.breadcrumb(crumb)
    assert_equal "GET /api/v1/payment_links/[FILTERED]", crumb.message
    assert_equal "https://api.example.test/api/v1/payment_links/[FILTERED]/checkout", crumb.data["url"]
    assert_equal "[FILTERED]", crumb.data["sql"]
    assert_equal "[FILTERED]", crumb.data["params"]

    event = FakeEvent.new(
      FakeRequest.new(
        "https://api.example.test/api/v1/payment_links/AbCd1234_-xyz/checkout?foo=1",
        "token=secret",
        "session=abc",
        { "email" => "player@example.test", "name" => "Avery" },
        { "Authorization" => "Bearer xyz" },
        { "HTTP_COOKIE" => "secret" }
      ),
      { "org" => "club" },
      { "phone" => "671-555-0123" },
      {},
      { "email" => "player@example.test" },
      {},
      "/api/v1/payment_links/AbCd1234_-xyz",
      "Failed for player@example.test",
      [crumb],
      FakeException.new([FakeExceptionValue.new(error_text)]),
      [{ "description" => "GET /api/v1/payment_links/AbCd1234_-xyz/checkout" }]
    )

    TelemetryPrivacy.event(event)
    assert_equal "https://api.example.test/api/v1/payment_links/[FILTERED]/checkout", event.request.url
    assert_nil event.request.query_string
    assert_nil event.request.cookies
    assert_equal "[FILTERED]", event.request.headers["Authorization"]
    assert_equal "[FILTERED]", event.extra["phone"]
    assert_equal "[FILTERED]", event.user["email"]
    assert_equal "/api/v1/payment_links/[FILTERED]", event.transaction
    assert_not_includes event.message, "player@example.test"
    assert_not_includes event.exception.values.first.value, "player@example.test"
    assert_equal "GET /api/v1/payment_links/[FILTERED]/checkout", event.spans.first["description"]
  end
end
