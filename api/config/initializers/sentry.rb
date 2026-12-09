# frozen_string_literal: true

require Rails.root.join("lib/telemetry_privacy")

# Env-driven Sentry initialization. Strict no-op when SENTRY_DSN is unset.
dsn = ENV["SENTRY_DSN"].to_s.strip
if dsn.present?
  Sentry.init do |config|
    config.dsn = dsn
    config.environment = ENV.fetch("SENTRY_ENVIRONMENT", Rails.env)
    config.enabled_environments = ENV.fetch("SENTRY_ENABLED_ENVIRONMENTS", "production,staging").split(",").map(&:strip).reject(&:blank?)
    config.release = ENV["SENTRY_RELEASE"].presence || ENV["RENDER_GIT_COMMIT"].presence
    config.send_default_pii = false
    config.sample_rate = 1.0
    config.traces_sample_rate = ENV.fetch("SENTRY_TRACES_SAMPLE_RATE", "0.1").to_f
    # Keep only :http_logger; omit :active_support_logger so SQL literals (with
    # prepared_statements: false) and unfiltered controller params never enter breadcrumbs.
    config.breadcrumbs_logger = [:http_logger]
    config.excluded_exceptions += [
      "ActionController::BadRequest",
      "ActionController::RoutingError",
      "ActiveRecord::RecordNotFound"
    ]

    config.before_breadcrumb = ->(breadcrumb, _hint) { TelemetryPrivacy.breadcrumb(breadcrumb) }
    config.before_send = ->(event, _hint) { TelemetryPrivacy.event(event) }
    config.before_send_transaction = ->(event, _hint) { TelemetryPrivacy.event(event) }
  end
end
