# frozen_string_literal: true

require "test_helper"
require Rails.root.join("lib/telemetry_privacy")

class TelemetryPrivacyAndSentryTest < ActiveSupport::TestCase
  FakeRequest = Struct.new(:url, :query_string, :cookies, :data, :headers, :env)
  FakeExceptionValue = Struct.new(:value)
  FakeException = Struct.new(:values)
  FakeBreadcrumb = Struct.new(:message, :data)
  FakeEvent = Struct.new(:event_id, :release, :sdk, :request, :tags, :extra, :contexts, :user, :dynamic_sampling_context, :transaction, :message, :breadcrumbs, :exception, :spans)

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

  test "TelemetryPrivacy redacts PII while preserving Sentry IDs, git SHAs, SDK metadata, and User-Agent" do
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

    event_id = "b7ad6b71692033319988776655443322"
    trace_id = "1234567890abcdef1234567890abcdef"
    span_id = "b7ad6b7169203331"
    git_sha = "674a19372e677a7bf4d16f47bd2aa435a3e0dfac"
    chrome_ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"

    event = FakeEvent.new(
      event_id,
      git_sha,
      { "name" => "sentry.ruby.rails", "version" => "5.28.1" },
      FakeRequest.new(
        "https://api.example.test/api/v1/payment_links/AbCd1234_-xyz/checkout?foo=1",
        "token=secret",
        "session=abc",
        { "email" => "player@example.test", "name" => "Avery" },
        { "Authorization" => "Bearer xyz", "User-Agent" => chrome_ua },
        { "HTTP_COOKIE" => "secret" }
      ),
      { "org" => "club" },
      { "phone" => "671-555-0123", "trace_id" => trace_id },
      {
        "trace" => { "trace_id" => trace_id, "span_id" => span_id, "parent_span_id" => "9988776655443322" },
        "browser" => { "name" => "Chrome", "version" => "131.0.0" },
        "os" => { "name" => "macOS", "version" => "15.0" },
        "runtime" => { "name" => "ruby", "version" => "3.3.4" },
        "custom" => { "email" => "player@example.test" }
      },
      { "email" => "player@example.test" },
      { "trace_id" => trace_id, "public_key" => "11223344556677889900aabbccddeeff", "release" => git_sha, "sample_rand" => "0.123456789", "transaction" => "/api/v1/payment_links/AbCd1234_-xyz" },
      "/api/v1/payment_links/AbCd1234_-xyz",
      "Failed for player@example.test (ref #{span_id})",
      [crumb],
      FakeException.new([FakeExceptionValue.new(error_text)]),
      [{ "span_id" => span_id, "trace_id" => trace_id, "description" => "GET /api/v1/payment_links/AbCd1234_-xyz/checkout", "data" => { "email" => "player@example.test" } }]
    )

    TelemetryPrivacy.event(event)
    assert_equal event_id, event.event_id
    assert_equal git_sha, event.release
    assert_equal "sentry.ruby.rails", event.sdk["name"]
    assert_equal chrome_ua, event.request.headers["User-Agent"]
    assert_equal "[FILTERED]", event.request.headers["Authorization"]
    assert_equal "https://api.example.test/api/v1/payment_links/[FILTERED]/checkout", event.request.url
    assert_nil event.request.query_string
    assert_nil event.request.cookies
    assert_equal "[FILTERED]", event.extra["phone"]
    assert_equal trace_id, event.extra["trace_id"]
    assert_equal trace_id, event.contexts["trace"]["trace_id"]
    assert_equal span_id, event.contexts["trace"]["span_id"]
    assert_equal "Chrome", event.contexts["browser"]["name"]
    assert_equal "ruby", event.contexts["runtime"]["name"]
    assert_equal "[FILTERED]", event.contexts["custom"]["email"]
    assert_equal "[FILTERED]", event.user["email"]
    assert_equal trace_id, event.dynamic_sampling_context["trace_id"]
    assert_equal git_sha, event.dynamic_sampling_context["release"]
    assert_equal "/api/v1/payment_links/[FILTERED]", event.dynamic_sampling_context["transaction"]
    assert_equal "/api/v1/payment_links/[FILTERED]", event.transaction
    assert_includes event.message, span_id
    assert_not_includes event.message, "player@example.test"
    assert_not_includes event.exception.values.first.value, "player@example.test"
    assert_equal span_id, event.spans.first["span_id"]
    assert_equal trace_id, event.spans.first["trace_id"]
    assert_equal "GET /api/v1/payment_links/[FILTERED]/checkout", event.spans.first["description"]
    assert_equal "[FILTERED]", event.spans.first["data"]["email"]
  end
end
