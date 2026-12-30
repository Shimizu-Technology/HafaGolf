# frozen_string_literal: true

# A pretend Stripe for tests. Nothing here reaches the network. It keeps checkouts per account, answers an account's
# idempotency key with the same checkout, and refuses what the real one refuses.
class FakeStripe
  Checkout = Struct.new(:id, :account, :url, :status, :payment_status, :amount_total, :payment_intent, :metadata, :params, :client_secret, keyword_init: true)

  attr_reader :checkouts, :created, :keys
  attr_accessor :fail

  def initialize
    @checkouts = {}
    @created = []
    @keys = {}
    @fail = {}
    @lock = Mutex.new
  end

  def create(params, opts = {})
    raise fail[:create] if fail[:create].is_a?(Exception)

    checkout = @lock.synchronize do
      seen = keys[opts.values_at(:api_key, :idempotency_key)] if opts[:idempotency_key]
      if seen
        raise Stripe::IdempotencyError.new("Same key, other parameters") unless seen[:params] == params.to_json
        next seen[:checkout]
      end

      total = params[:line_items].sum { |line| line[:price_data][:unit_amount] * line[:quantity] }
      id = "cs_#{checkouts.size + 1}_#{SecureRandom.hex(4)}"
      made = Checkout.new(id: id, account: opts[:api_key], url: "https://checkout.stripe.test/#{id}", status: "open", payment_status: "unpaid",
                          amount_total: total, metadata: params[:metadata], params: params)
      created << made
      checkouts[id] = made
      keys[opts.values_at(:api_key, :idempotency_key)] = { params: params.to_json, checkout: made } if opts[:idempotency_key]
      made
    end
    sleep(fail[:slow]) if fail[:slow]
    # The checkout was made, but its answer got lost.
    raise Stripe::APIConnectionError.new("no answer") if fail.delete(:lose_answer)
    checkout.dup
  end

  def retrieve(id, opts = {})
    raise fail[:retrieve] if fail[:retrieve]

    find(id, opts).dup
  end

  def expire(id, _params = {}, opts = {})
    raise fail[:expire] if fail[:expire]

    checkout = find(id, opts)
    raise Stripe::InvalidRequestError.new("Only open checkouts can be expired", nil) unless checkout.status == "open"

    checkout.status = "expired"
    checkout.dup
  end

  def add(id, account:, amount: 10_000, **attributes)
    checkouts[id] = Checkout.new(id: id, account: account, url: "https://checkout.stripe.test/#{id}", status: "open", payment_status: "unpaid", amount_total: amount, metadata: {}, **attributes)
  end

  def pay(id)
    checkout = checkouts.fetch(id)
    raise "This checkout can't be paid any more" unless checkout.status == "open"

    checkout.status = "complete"
    checkout.payment_status = "paid"
    checkout.payment_intent = "pi_#{id}"
    checkout
  end

  def payable = checkouts.values.select { |checkout| checkout.status == "open" }

  def use
    stubs = { create: method(:create), retrieve: method(:retrieve), expire: method(:expire) }
    originals = stubs.keys.index_with { |name| Stripe::Checkout::Session.method(name) }
    stubs.each { |name, stub| Stripe::Checkout::Session.define_singleton_method(name) { |*args| stub.call(*args) } }
    intent = Stripe::PaymentIntent.method(:retrieve)
    Stripe::PaymentIntent.define_singleton_method(:retrieve) { |*_args| Struct.new(:payment_method).new(nil) }
    yield self
  ensure
    originals&.each { |name, original| Stripe::Checkout::Session.define_singleton_method(name, original) }
    Stripe::PaymentIntent.define_singleton_method(:retrieve, intent) if intent
  end

  private

  def find(id, opts)
    checkout = checkouts[id]
    raise Stripe::InvalidRequestError.new("No such checkout.session: '#{id}'", nil) unless checkout && checkout.account == opts[:api_key]

    checkout
  end
end
