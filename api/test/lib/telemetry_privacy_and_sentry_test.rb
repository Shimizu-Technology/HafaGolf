# frozen_string_literal: true

require "test_helper"
require Rails.root.join("lib/telemetry_privacy")

class TelemetryPrivacyAndSentryTest < ActiveSupport::TestCase
  test "Sentry remains uninitialized when SENTRY_DSN is unset" do
    assert_nil ENV["SENTRY_DSN"].presence
    assert_not Sentry.initialized?
  end

  test "TelemetryPrivacy scrubs bearer paths, query strings, and PII fields" do
    assert_equal "/pay/[FILTERED]", TelemetryPrivacy.path("/pay/tok_live_abc123?foo=bar")
    assert_equal "/webhooks/stripe/orgs/[FILTERED]", TelemetryPrivacy.path("/webhooks/stripe/orgs/wh_secret_123")
    assert_equal "/score/verify", TelemetryPrivacy.path("/score/verify?token=magic_secret_xyz")

    scrubbed = TelemetryPrivacy.scrub({
      "authorization" => "Bearer secret",
      "email" => "player@example.test",
      "phone" => "+16715550123",
      "url" => "https://golf.example.test/pay/secret_token_99?org=club",
      "status" => "ok"
    })

    assert_equal "[FILTERED]", scrubbed["authorization"]
    assert_equal "[FILTERED]", scrubbed["email"]
    assert_equal "[FILTERED]", scrubbed["phone"]
    assert_equal "https://golf.example.test/pay/[FILTERED]", scrubbed["url"]
    assert_equal "ok", scrubbed["status"]
  end
end
