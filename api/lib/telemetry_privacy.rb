# frozen_string_literal: true

# Scrubs bearer tokens, payment/portal URLs, SQL literals, and PII before sending telemetry to Sentry
# while preserving Sentry's own structural metadata (event_id, trace_id, span_id, sdk, browser/os/runtime).
module TelemetryPrivacy
  FILTERED = "[FILTERED]"
  SECRET_PATH = %r{(/(?:api/v1/)?(?:payment_links|checkout/session|pay|sponsor-portal|score/verify|webhooks/stripe/orgs)/)([^/?#]+)}i
  URL_IN_TEXT = %r{https?://[^\s<>"']+|(?<![A-Za-z0-9._-])/(?:api|pay|admin|sponsor-portal|score|webhooks|payment_links)/[^\s<>"']+}i
  EMAIL_IN_TEXT = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i
  PHONE_IN_TEXT = /(?<![A-Za-z0-9_])(?:\+?\d{1,3}[\s.-]?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\d{3}[\s.-]\d{3}[\s.-]\d{4}|\d{3}[\s.-]\d{4})(?![A-Za-z0-9_])/
  PG_DETAIL_VALUE = /(Key \([^)]+\)=\()([^)]+)(\))/i
  SQL_QUOTED_LITERAL = /'[^'\n]{2,}'/
  SECRET_KEY = /authorization|cookie|token|credential|password|secret|email|phone|stripe|webhook|\A(?:code|verification_code|otp|sql|binds|params|body|name|contact_name|partner_name|donor_name|purchaser_name|golfer_name|winner_name)\z|query(?:_string)?|http\.query|request_body/i
  URL_KEY = /\A(?:url|href|path|location|referer|referrer|transaction|from|to)\z/i
  PRESERVED_KEY = /\A(?:event_id|trace_id|span_id|parent_span_id|public_key|release|sdk|sample_rand|sample_rate|timestamp|start_timestamp|user-agent|user_agent)\z/i
  PRESERVED_CONTEXT_KEYS = %w[trace browser os runtime device app].freeze

  class << self
    def path(value)
      return value unless value.is_a?(String)

      value.split(/[?#]/, 2).first.to_s.gsub(SECRET_PATH) do
        prefix = Regexp.last_match(1)
        "#{prefix}#{FILTERED}"
      end
    end

    def text(value)
      return value unless value.is_a?(String)

      redacted = value.gsub(URL_IN_TEXT) { |url| path(url) }
      redacted = redacted.gsub(PG_DETAIL_VALUE) { "#{Regexp.last_match(1)}#{FILTERED}#{Regexp.last_match(3)}" }
      redacted = redacted.gsub(EMAIL_IN_TEXT, FILTERED)
      redacted = redacted.gsub(PHONE_IN_TEXT, FILTERED)
      redacted.gsub(SQL_QUOTED_LITERAL, "'#{FILTERED}'")
    end

    def scrub(value, key: nil)
      return value if key && key.to_s.match?(PRESERVED_KEY)
      return FILTERED if key && key.to_s.match?(SECRET_KEY)

      case value
      when Hash then value.to_h { |name, item| [name, scrub(item, key: name)] }
      when Array then value.map { |item| scrub(item) }
      when String then key && key.to_s.match?(URL_KEY) ? path(value) : text(value)
      else value
      end
    end

    def scrub_contexts(contexts)
      return contexts unless contexts.is_a?(Hash)

      contexts.to_h do |ctx_name, ctx_value|
        if PRESERVED_CONTEXT_KEYS.include?(ctx_name.to_s)
          [ctx_name, ctx_value]
        else
          [ctx_name, scrub(ctx_value)]
        end
      end
    end

    def scrub_span(span)
      if span.is_a?(Hash)
        span.to_h do |k, v|
          case k.to_s
          when "description" then [k, text(v)]
          when "data" then [k, scrub(v)]
          else [k, v]
          end
        end
      else
        span.description = text(span.description) if span.respond_to?(:description) && span.respond_to?(:description=)
        span.data = scrub(span.data) if span.respond_to?(:data) && span.respond_to?(:data=)
        span
      end
    end

    def breadcrumb(breadcrumb)
      breadcrumb.message = text(breadcrumb.message)
      breadcrumb.data = scrub(breadcrumb.data)
      breadcrumb
    end

    def event(event)
      if (request = event.request)
        request.url = path(request.url)
        request.query_string = nil
        request.cookies = nil
        request.data = request.data.is_a?(Hash) ? scrub(parameter_filter.filter(request.data)) : nil
        request.headers = scrub(request.headers)
        request.env = scrub(request.env)
      end

      %i[tags extra user].each do |attribute|
        next unless event.respond_to?(attribute) && event.respond_to?("#{attribute}=")

        event.public_send("#{attribute}=", scrub(event.public_send(attribute)))
      end

      if event.respond_to?(:contexts) && event.respond_to?(:contexts=)
        event.contexts = scrub_contexts(event.contexts)
      end

      if event.respond_to?(:dynamic_sampling_context) && event.respond_to?(:dynamic_sampling_context=)
        dsc = event.dynamic_sampling_context
        if dsc.is_a?(Hash)
          event.dynamic_sampling_context = dsc.to_h do |k, v|
            k.to_s == "transaction" ? [k, path(v)] : [k, v]
          end
        end
      end

      event.transaction = path(event.transaction) if event.respond_to?(:transaction) && event.respond_to?(:transaction=)
      event.message = text(event.message) if event.respond_to?(:message) && event.respond_to?(:message=)
      event.breadcrumbs&.each { |item| breadcrumb(item) }
      if event.respond_to?(:exception)
        event.exception&.values&.each { |exception| exception.value = text(exception.value) }
      end
      if event.respond_to?(:spans) && event.respond_to?(:spans=) && event.spans.is_a?(Array)
        event.spans = event.spans.map { |span| scrub_span(span) }
      end
      event
    end

    private

    def parameter_filter
      ActiveSupport::ParameterFilter.new(Rails.application.config.filter_parameters)
    end
  end
end
