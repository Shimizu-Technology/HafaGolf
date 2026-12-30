# frozen_string_literal: true

module Payments
  # Thread-safe Stripe adapter that passes `{ api_key: ... }` on every Stripe API call
  # instead of mutating global `Stripe.api_key`, preventing cross-org credential leakage
  # under multithreaded Puma.
  class StripeAdapter < ProviderAdapter
    def configured?
      secret_key.present?
    end

    def secret_key
      if payment_config.platform_collect?
        StripeConfig.platform_secret_key
      elsif payment_config.client_processor?
        payment_config.encrypted_secret_key.presence
      end
    end

    def publishable_key
      if payment_config.platform_collect?
        StripeConfig.platform_publishable_key
      elsif payment_config.client_processor?
        payment_config.encrypted_public_key.presence
      end
    end

    def webhook_secret
      if payment_config.platform_collect?
        StripeConfig.platform_webhook_secret
      elsif payment_config.client_processor?
        payment_config.encrypted_webhook_secret.presence
      end
    end

    def create_checkout_session(params, idempotency_key: nil)
      require_secret_key!
      opts = request_opts
      opts = opts.merge(idempotency_key: idempotency_key) if idempotency_key.present?
      Stripe::Checkout::Session.create(params, opts)
    end

    def retrieve_checkout_session(session_id)
      require_secret_key!
      Stripe::Checkout::Session.retrieve(session_id, request_opts)
    end

    def expire_checkout_session(session_id)
      require_secret_key!
      Stripe::Checkout::Session.expire(session_id, {}, request_opts)
    end

    def retrieve_payment_intent(payment_intent_id)
      require_secret_key!
      Stripe::PaymentIntent.retrieve(payment_intent_id, request_opts)
    end

    def retrieve_payment_method(payment_method_id)
      require_secret_key!
      Stripe::PaymentMethod.retrieve(payment_method_id, request_opts)
    end

    VALID_REFUND_REASONS = %w[duplicate fraudulent requested_by_customer].freeze

    def create_refund(payment_intent:, amount: nil, reason: "requested_by_customer", metadata: nil, idempotency_key: nil)
      require_secret_key!
      payload = { payment_intent: payment_intent }
      payload[:amount] = amount.to_i if amount.present?
      stripe_reason = reason.to_s.strip
      payload[:reason] = VALID_REFUND_REASONS.include?(stripe_reason) ? stripe_reason : "requested_by_customer"
      payload[:metadata] = metadata if metadata.present?

      opts = request_opts
      opts = opts.merge(idempotency_key: idempotency_key) if idempotency_key.present?

      Stripe::Refund.create(payload, opts)
    end

    def construct_webhook_event(payload:, sig_header:)
      secret = webhook_secret
      if secret.present?
        Stripe::Webhook.construct_event(payload, sig_header, secret)
      else
        if StripeConfig.strict_webhook_signatures_required?
          raise Stripe::SignatureVerificationError.new(
            "Stripe webhook secret is required in staging and production",
            sig_header
          )
        end

        data = JSON.parse(payload, symbolize_names: true)
        Stripe::Event.construct_from(data)
      end
    end

    private

    def request_opts
      { api_key: secret_key }
    end

    def require_secret_key!
      raise "Stripe is not configured for this organization" if secret_key.blank?
    end
  end
end
