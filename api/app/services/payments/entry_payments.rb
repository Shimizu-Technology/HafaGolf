# frozen_string_literal: true

module Payments
  # One payment per entry. Every way to pay online, close a checkout or record a payment goes through here.
  #
  # - An entry has at most one open attempt, saved before the processor is called.
  # - A retry reuses that attempt and its idempotency key, so an unanswered request can't make a second checkout.
  # - Before a new attempt, the open one is read with the account that made it. If it can't be read or
  #   closed, nothing new is opened and the organizer is told why.
  # - A payment is recorded against its own attempt and never overwrites the agreed price.
  #
  # The processor is always called outside a database transaction.
  class EntryPayments
    # What happened. `code` is one of the symbols below.
    #   :checkout        go to `url`
    #   :settled         there was nothing to pay, and the entry is paid
    #   :paid            it is paid already
    #   :amount_changed  `amount_due_cents` is not the amount the person agreed to
    #   :amount_unknown  nothing says what the entry owes. The organizer has to confirm it.
    #   :checking        an earlier payment can't be ruled out. The organizer has to look.
    #   :processing      the processor is still deciding
    #   :retry           the processor didn't answer. Nobody was given a page to pay on, so trying again is safe.
    #   :rejected        the processor refused to make a checkout
    #   :open, :closed   for reading and closing
    #   :changed         letting them pay again was about an earlier attempt
    #   :still_payable   that page can still be paid, so a second one isn't opened next to it
    #   :not_payable, :refunded, :online_off, :outside_off, :not_configured
    Answer = Struct.new(:code, :attempt, :session, :url, :amount_due_cents, :problem, keyword_init: true)
    Receipt = Struct.new(:code, :record, :attempt, keyword_init: true) # :new, :already, :extra or :unknown

    class Unreadable < StandardError; end
    class Processing < StandardError; end

    # More steps than an entry can have checkouts to close. It only stops an endless loop.
    MAX_STEPS = 8

    attr_reader :entry, :organization

    def initialize(record_class, record_id, organization_id)
      @organization = Organization.find(organization_id)
      TenantContext.with_organization(organization_id) do
        @entry = Entry.for(record_class.find(record_id))
        @entry.tournament
        @organization.effective_payment_config
      end
    end

    def self.for(record, organization_id: nil)
      new(record.class, record.id, organization_id || TenantContext.with_platform_access { record.tournament.organization_id })
    end

    # Opens the payment page for this entry, or gives back the one already open.
    # `kind` is "stripe" or "external", for the card page or the organizer's outside page.
    def start(kind:, expected_amount: nil, cancel_path: nil)
      MAX_STEPS.times do
        step = locked { next_step(kind: kind, expected_amount: expected_amount, cancel_path: cancel_path) }
        return step if step.is_a?(Answer)

        outcome = if step[:create]
                    open_checkout(step[:create])
                  else
                    look_at(step[:attempt], keep_amount: step[:keep_amount])
                  end
        return outcome unless outcome.code == :closed
      end
      Answer.new(code: :retry)
    end

    # Closes whatever is open, so nobody can pay for the entry as it was.
    # Answers :closed, :paid when it turns out to be paid, or why it can't be closed.
    def close_open(reason:)
      MAX_STEPS.times do
        attempt = locked { open_attempt }
        return Answer.new(code: :closed) unless attempt

        outcome = look_at(attempt, reason: reason)
        return outcome unless outcome.code == :closed
      end
      Answer.new(code: :checking)
    end

    # Reads the open attempt without closing it. A payment it finds is recorded.
    def look
      MAX_STEPS.times do
        attempt = locked { open_attempt }
        return Answer.new(code: :closed) unless attempt

        outcome = look_at(attempt, close: false)
        return outcome unless outcome.code == :closed
      end
      Answer.new(code: :checking)
    end

    # "Not paid. Let them pay again". The organizer has checked the payment account.
    # A checkout Stripe can tell us about is never released: Stripe's answer decides. One it can't tell us about
    # is only released once nobody can pay on it any more.
    # `attempt_id` is the attempt they looked for. Nil is a trip to an outside page from before attempts were kept.
    def release(admin:, attempt_id:)
      attempt_id ||= locked { open_attempt&.id if entry.attempts.open.none? }
      outcome = look
      return outcome unless outcome.code == :checking && outcome.attempt

      locked do
        attempt = outcome.attempt.lock!
        next Answer.new(code: entry.attempts.open.exists? ? :changed : :closed) unless attempt.open? && attempt.id == attempt_id.to_i
        next Answer.new(code: :still_payable, attempt: attempt) if attempt.page_closes_at&.future?

        attempt.update!(status: "closed", closed_reason: "released", closed_at: Time.current, checkout_params: nil,
                        closed_by_id: admin&.id, closed_by_name: admin&.name.presence || admin&.email)
        entry.records.each { |record| settle(record, payment_status: "unpaid") if record.payment_status == "pending" }
        ActivityLog.log(
          admin: admin, action: "payment_reopened", target: entry.primary, tournament: entry.tournament,
          details: "Checked the payment account, found no payment for #{entry.primary.name}, and let them pay again",
          metadata: { payment_attempt_id: attempt.id, kind: attempt.kind, amount_cents: attempt.amount_cents }
        )
        Answer.new(code: :closed, attempt: attempt)
      end
    end

    # Records a payment the processor says is in.
    def record_payment(session, origin:, attempt: nil, card: {}, via: nil)
      receipt = locked do
        attempt = attempt ? attempt.lock! : recorded_attempt(session)
        if attempt&.paid?
          # The notice usually comes first, so whoever just paid a second time still has to be told.
          next Receipt.new(code: attempt.review_reason == "second_payment" ? :extra : :already, record: entry.primary, attempt: attempt)
        end

        apply_payment(attempt, session, origin: origin, card: card, via: via)
      end
      # Nobody should be able to pay the same entry on another page. If one can't be closed it is listed for the organizer.
      close_open(reason: "paid") if receipt.code.in?(%i[new extra])
      announce(receipt) if receipt.code == :new
      receipt
    end

    private

    def locked(&block)
      TenantContext.with_organization(organization.id) do
        ActiveRecord::Base.transaction(requires_new: true) do
          entry.lock!
          block.call
        end
      end
    end

    def settle(record, **attributes)
      record.settling_payment = true
      record.assign_attributes(attributes)
      record.save!(validate: false)
    ensure
      record.settling_payment = false
    end

    # --- Deciding, with the entry locked -----------------------------------------

    def next_step(kind:, expected_amount:, cancel_path:)
      amount = entry.amount_due_cents
      return Answer.new(code: :paid) if entry.paid?
      return Answer.new(code: :refunded) if entry.refunded?
      return Answer.new(code: :not_payable) if entry.cancelled? || entry.waitlist?
      return Answer.new(code: :amount_unknown) if amount.nil?
      return Answer.new(code: :amount_changed, amount_due_cents: amount) if expected_amount.present? && expected_amount.to_s != amount.to_s

      config = organization.effective_payment_config
      adapter = Resolver.for(organization, config: config)
      outside_url = outside_page_url(config)
      return Answer.new(code: :online_off) if kind == "stripe" && !config.stripe_mode?
      return Answer.new(code: :outside_off) if kind == "external" && outside_url.blank?

      if (attempt = open_attempt)
        # It is only offered again if it is the only one, for this amount, on the account in use now.
        reusable = kind == "stripe" && !attempt.external? && entry.unrecorded_session_ids.empty? &&
                   attempt.account_origin.in?([nil, adapter.account_origin]) && attempt.simulated? == adapter.test_mode?
        return { attempt: attempt, keep_amount: (amount if reusable) }
      end

      return settle_nothing_due if amount.zero?
      return Answer.new(code: :not_configured) if kind == "stripe" && !adapter.test_mode? && !adapter.configured?

      # From here on the price is the one this person agreed to pay, so it is saved with the entry.
      settle(entry.deciding, **entry.deciding.agreed_price_attributes(amount)) if entry.agreed_cents.nil?

      if kind == "external"
        create_attempt(kind: "external", amount_cents: amount)
        entry.records.each { |record| settle(record, payment_type: "swipe_simple", payment_status: "pending") }
        return Answer.new(code: :checkout, url: outside_url, amount_due_cents: amount)
      end

      attempt = build_attempt(kind: adapter.test_mode? ? "simulated" : "stripe", amount_cents: amount,
                              account_origin: adapter.account_origin, expires_at: PaymentAttempt::LIFETIME.from_now)
      if attempt.simulated?
        attempt.checkout_session_id = "test_session_#{SecureRandom.hex(16)}"
        attempt.save!
        remember_session(attempt)
        return Answer.new(code: :checkout, attempt: attempt, url: return_url(attempt.checkout_session_id))
      end

      attempt.save!
      attempt.update!(checkout_params: checkout_params(attempt, cancel_path))
      # Sent as the database gives it back, so a retry sends exactly the same request with the same key.
      { create: attempt.reload }
    end

    # The open attempt. A checkout or a trip to an outside page from before attempts were kept becomes one here.
    def open_attempt
      existing = entry.attempts.open.order(:id).first
      return existing if existing

      if (session_id = entry.unrecorded_session_ids.first)
        create_attempt(kind: "stripe", checkout_session_id: session_id)
      elsif entry.unrecorded_outside?
        create_attempt(kind: "external", amount_cents: entry.amount_due_cents)
      end
    end

    def build_attempt(**attributes)
      PaymentAttempt.new(organization_id: organization.id, tournament_id: entry.tournament.id,
                         golfer_id: entry.golfer&.id, registration_id: entry.registration&.id, **attributes)
    end

    def create_attempt(**attributes) = build_attempt(**attributes).tap(&:save!)

    # The older code finds a payment by this column, so it stays filled in. Nobody changed the entry, so its version
    # stays: an edit that first has to close a checkout would otherwise refuse itself as out of date.
    def remember_session(attempt)
      entry.primary.update_columns(stripe_checkout_session_id: attempt.checkout_session_id)
    end

    def settle_nothing_due
      entry.records.each do |record|
        attributes = { payment_status: "paid", payment_amount_cents: 0, agreed_amount_cents: 0, paid_at: Time.current, payment_verified_at: nil, payment_notes: "Nothing to pay. The total was $0." }
        attributes[:registration_status] = "confirmed" if record.registration_status == "pending"
        settle(record, **attributes)
      end
      ActivityLog.log(admin: nil, action: "payment_completed", target: entry.primary, tournament: entry.tournament,
                      details: "Nothing to pay for #{entry.primary.name}. The total was $0, so no payment page was opened.")
      Answer.new(code: :settled, amount_due_cents: 0)
    end

    def outside_page_url(config)
      tournament = entry.tournament
      walk_in = entry.primary.payment_type == "walk_in" || (!tournament.registration_open? && tournament.walkin_registration_open?)
      (tournament.walkin_swipe_simple_url.presence if walk_in) || tournament.swipe_simple_url.presence ||
        (config.external_walkin_url.presence if walk_in) || config.external_checkout_url.presence
    end

    # --- Asking the processor ----------------------------------------------------

    # Makes the checkout for a saved attempt. Nobody has its address until this answers.
    def open_checkout(attempt)
      session = make_session(attempt)
      return Answer.new(code: :closed) unless save_session(attempt, session)

      Answer.new(code: :checkout, attempt: attempt, session: session, url: session.url, amount_due_cents: attempt.amount_cents)
    rescue Stripe::InvalidRequestError, Stripe::AuthenticationError, Stripe::PermissionError => e
      # Refused the first time it was asked, so no checkout exists.
      Rails.logger.error("Stripe refused a checkout: #{e.message}")
      close(attempt, "not_created")
      Answer.new(code: :rejected, attempt: attempt)
    rescue Stripe::StripeError, Unreadable => e
      Rails.logger.warn("Stripe did not answer when a checkout was made: #{e.message}")
      Answer.new(code: :retry, attempt: attempt)
    end

    # Reads an open attempt and does what the answer calls for. `keep_amount` gives the page back
    # if it is still open for that amount. Otherwise an open one is closed, unless `close` is false.
    def look_at(attempt, keep_amount: nil, close: true, reason: "replaced")
      return Answer.new(code: :checking, attempt: attempt, problem: :outside) if attempt.external?

      if attempt.simulated?
        return Answer.new(code: :open, attempt: attempt) unless close || keep_amount
        return Answer.new(code: :checkout, attempt: attempt, url: return_url(attempt.checkout_session_id)) if keep_amount && attempt.amount_cents == keep_amount

        return close(attempt, reason)
      end

      # Its request was never answered, so nobody has the page. It is only asked for again when that matters.
      return Answer.new(code: :open, attempt: attempt) if attempt.checkout_session_id.nil? && !close && !keep_amount

      adapter, session = read(attempt)
      return close(attempt, "not_created") unless session

      if session.payment_status == "paid"
        record_payment(session, origin: adapter.account_origin, attempt: attempt)
        return Answer.new(code: :paid, attempt: attempt, session: session)
      end

      case session.status
      when "expired" then close(attempt, "expired")
      when "open"
        if keep_amount && session.amount_total == keep_amount && session.url.present?
          clear_problem(attempt)
          Answer.new(code: :checkout, attempt: attempt, session: session, url: session.url, amount_due_cents: keep_amount)
        elsif close
          adapter.expire_checkout_session(session.id)
          close(attempt, reason)
        else
          clear_problem(attempt)
          Answer.new(code: :open, attempt: attempt, session: session)
        end
      else
        raise Processing, PaymentAttempt::PROCESSING
      end
    rescue Processing => e
      blocked(attempt, :processing, e.message)
    rescue Stripe::StripeError => e
      Rails.logger.warn("Could not read or close checkout attempt #{attempt.id}: #{e.message}")
      # Without a session nobody has the page, so this is a wait and not a doubt about a payment.
      attempt.checkout_session_id.nil? ? Answer.new(code: :retry, attempt: attempt) : blocked(attempt, :checking, "Stripe didn't answer, or refused to close the payment page")
    rescue Unreadable => e
      blocked(attempt, :checking, e.message)
    end

    # The account that made the checkout, and the checkout. No checkout means none was ever made.
    def read(attempt)
      adapters = locked { Accounts.for(organization, attempt.account_origin) }
      raise Unreadable, "The Stripe account this payment page was made with is no longer connected" if adapters.empty?

      if attempt.checkout_session_id.nil?
        return if attempt.expires_at&.past?

        begin
          session = make_session(attempt, adapter: adapters.first)
        rescue Stripe::InvalidRequestError
          return # The same request is refused, so the first one made nothing either.
        end
        save_session(attempt, session, even_if_closed: true)
        # An answer to the same key can be as old as the first request, so ask how the checkout is now.
        return [adapters.first, adapters.first.retrieve_checkout_session(session.id)]
      end

      adapters.each do |adapter|
        session = adapter.retrieve_checkout_session(attempt.checkout_session_id)
        next unless session.id == attempt.checkout_session_id

        locked { attempt.update_columns(account_origin: adapter.account_origin, amount_cents: attempt.amount_cents || session.amount_total) } if attempt.account_origin.nil?
        return [adapter, session]
      rescue Stripe::InvalidRequestError
        next # Not one of this account's checkouts.
      end
      raise Unreadable, "The connected Stripe account doesn't have this payment page. It was made with another account"
    end

    def make_session(attempt, adapter: nil)
      adapter ||= locked { Accounts.for(organization, attempt.account_origin) }.first
      raise Unreadable, "The Stripe account is no longer connected" unless adapter

      adapter.create_checkout_session(attempt.checkout_params.deep_symbolize_keys, idempotency_key: attempt.idempotency_key)
    end

    # False if the attempt was closed while the processor was answering.
    def save_session(attempt, session, even_if_closed: false)
      locked do
        attempt.lock!
        attempt.update!(checkout_session_id: session.id, checkout_params: nil, problem: nil, problem_at: nil)
        remember_session(attempt) if attempt.open?
        attempt.open? || even_if_closed
      end
    end

    def close(attempt, reason)
      locked do
        attempt.lock!
        attempt.update!(status: "closed", closed_reason: reason, closed_at: Time.current, checkout_params: nil, problem: nil, problem_at: nil) if attempt.open?
      end
      Answer.new(code: :closed, attempt: attempt)
    end

    def blocked(attempt, code, message)
      locked do
        attempt.lock!
        attempt.update!(problem: message, problem_at: Time.current) if attempt.open?
      end
      Answer.new(code: code, attempt: attempt, problem: message)
    end

    def clear_problem(attempt)
      locked { attempt.update!(problem: nil, problem_at: nil) } if attempt.problem
    end

    # --- Recording, with the entry locked ----------------------------------------

    def recorded_attempt(session)
      PaymentAttempt.find_by(checkout_session_id: session.id)&.lock!
    end

    def apply_payment(attempt, session, origin:, card:, via:)
      # A notice doesn't always carry the amount.
      paid_cents = (session.amount_total if session.respond_to?(:amount_total)) || attempt&.amount_cents || entry.amount_due_cents
      intent = payment_intent_id(session)
      agreed = entry.agreed_cents
      code = if entry.settled? && entry.holds_payment?(intent) then :already
             elsif entry.settled? then :extra
             else :new
             end
      review = case code
               when :extra then "second_payment"
               when :new
                 if entry.cancelled? then "paid_after_cancel"
                 elsif entry.waitlist? then "paid_on_waitlist"
                 elsif agreed && agreed != paid_cents then "amount_differs"
                 end
               end

      attempt ||= build_attempt(kind: "stripe", checkout_session_id: session.id)
      attempt.update!(status: "paid", checkout_session_id: session.id, account_origin: attempt.account_origin || origin,
                      payment_intent_id: intent, paid_amount_cents: paid_cents, paid_at: Time.current, review_reason: review,
                      amount_cents: attempt.amount_cents || paid_cents, checkout_params: nil, problem: nil, problem_at: nil)

      # Another checkout from before attempts were kept may still be open. Take it in now, so it gets closed.
      open_attempt unless code == :already || entry.unrecorded_session_ids.empty?

      case code
      when :already then fill_in_missing(intent, origin, paid_cents, card)
      when :new then mark_paid(intent, origin, agreed || paid_cents, paid_cents, card, via)
      end
      log_payment(attempt, code, paid_cents, agreed)
      Receipt.new(code: code, record: entry.primary, attempt: attempt)
    end

    def mark_paid(intent, origin, agreed_cents, paid_cents, card, via)
      at = Time.current.in_time_zone("Pacific/Guam").strftime("%B %d, %Y at %I:%M %p")
      entry.records.each do |record|
        attributes = {
          payment_status: "paid", payment_type: "stripe", payment_method: "stripe",
          stripe_payment_intent_id: intent, stripe_account_origin: origin,
          stripe_card_brand: card[:brand], stripe_card_last4: card[:last4],
          payment_amount_cents: agreed_cents, agreed_amount_cents: agreed_cents, paid_at: record.paid_at || Time.current,
          # Whoever recorded an earlier payment that was undone didn't record this one.
          payment_verified_at: nil, payment_verified_by_id: nil, payment_verified_by_name: nil,
          payment_notes: "#{via || 'Paid via Stripe'} on #{at} (Guam Time)"
        }
        attributes[:registration_status] = "confirmed" if record.registration_status == "pending"
        attributes[:payment_status] = "refunded" if paid_cents.to_i.positive? && record.refund_amount_cents.to_i >= paid_cents
        settle(record, **attributes)
      end
    end

    # The refund or dispute notice came first. Only what it left out is filled in.
    def fill_in_missing(intent, origin, paid_cents, card)
      entry.records.each do |record|
        missing = {
          stripe_payment_intent_id: intent, stripe_account_origin: origin, paid_at: Time.current,
          stripe_card_brand: card[:brand], stripe_card_last4: card[:last4]
        }.select { |name, value| value.present? && record.public_send(name).blank? }
        missing[:payment_amount_cents] = paid_cents if record.payment_amount_cents.nil?
        settle(record, **missing)
      end
    end

    def log_payment(attempt, code, paid_cents, agreed)
      dollars = ->(cents) { "$#{format('%.2f', cents.to_i / 100.0)}" }
      if code == :new
        ActivityLog.log(admin: nil, action: "payment_completed", target: entry.primary, tournament: entry.tournament,
                        details: "Payment of #{dollars.(paid_cents)} completed via Stripe#{' (Test Mode)' if attempt.simulated?}")
      end
      return unless attempt.review_reason

      details = {
        "second_payment" => "A second payment of #{dollars.(paid_cents)} came in for #{entry.primary.name}, who had already paid",
        "paid_after_cancel" => "#{entry.primary.name} paid #{dollars.(paid_cents)} after the entry was cancelled",
        "paid_on_waitlist" => "#{entry.primary.name} paid #{dollars.(paid_cents)} while on the waitlist",
        "amount_differs" => "#{entry.primary.name} paid #{dollars.(paid_cents)}, and the agreed price is #{dollars.(agreed)}"
      }.fetch(attempt.review_reason)
      ActivityLog.log(admin: nil, action: "payment_needs_review", target: entry.primary, tournament: entry.tournament,
                      details: details, metadata: { payment_attempt_id: attempt.id, payment_intent_id: attempt.payment_intent_id })
    end

    def payment_intent_id(session)
      value = session.respond_to?(:payment_intent) ? session.payment_intent : nil
      value.respond_to?(:id) ? value.id : value.presence
    end

    # Raffle tickets, emails and the live screens. The payment is saved by now, so nothing here may undo or hide it.
    def announce(receipt)
      record = receipt.record
      serialized = nil
      TenantContext.with_organization(organization.id) do
        serialized = record.is_a?(Registration) ? RegistrationSerializer.new(record.reload, amounts: :all).as_json : GolferSerializer.new(record.reload, amounts: :all).as_json
        ActiveRecord::Base.transaction(requires_new: true) do
          record.create_raffle_tickets!
          record.create_purchased_raffle_tickets! if record.is_a?(Golfer)
        end
      rescue StandardError => e
        Rails.logger.warn("Failed to create raffle tickets after a payment: #{e.message}")
      end

      if record.is_a?(Golfer)
        GolferMailer.with(accepted_cents: receipt.attempt.paid_amount_cents).confirmation_with_payment_email(record).deliver_later
        AdminMailer.notify_new_registration_with_payment(record).deliver_later(wait: 2.seconds)
      end
      event = record.is_a?(Golfer) ? { action: "payment_confirmed", golfer: serialized } : { action: "registration_payment_confirmed", registration: serialized }
      GolfersChannel.announce(record.tournament_id, event)
    rescue StandardError => e
      Rails.logger.error("Failed to announce a payment: #{e.message}")
    end

    # --- What the payment page says ----------------------------------------------

    def return_url(session_id) = OrgUrlBuilder.public_url(organization, "/payment/success?session_id=#{session_id}")

    def checkout_params(attempt, cancel_path)
      record = entry.primary
      team = record.is_a?(Registration)
      name = team ? record.display_team_name : record.name
      email = team ? (record.contact_email.presence || record.captain&.email) : record.email
      ids = { organization_id: organization.id.to_s, tournament_id: entry.tournament.id.to_s, item_type: "registration",
              (team ? :registration_id : :golfer_id) => record.id.to_s, payment_attempt_id: attempt.id.to_s }
      metadata = ids.merge(golfer_name: name, golfer_email: email.to_s)
      cancel_path ||= "/payment/cancel?#{team ? 'registration_id' : 'golfer_id'}=#{record.id}&tournament_slug=#{CGI.escape(entry.tournament.slug.to_s)}"

      {
        payment_method_types: ["card"],
        line_items: line_items(name),
        mode: "payment",
        success_url: return_url("{CHECKOUT_SESSION_ID}"),
        cancel_url: OrgUrlBuilder.public_url(organization, cancel_path),
        metadata: metadata,
        payment_intent_data: { metadata: metadata },
        billing_address_collection: "required",
        expires_at: attempt.expires_at.to_i,
        customer_email: email.presence
      }.compact
    end

    # The payment page lists the entry and each extra, so the total explains itself.
    def line_items(payer_name)
      entry.amount_lines.map do |line|
        main = line.kind == "entry"
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: main ? "#{entry.tournament.name} Entry Fee" : line.name,
              description: main ? "Golf Tournament Registration - #{payer_name}" : line.description || "Tournament Add-On"
            },
            unit_amount: line.unit_price_cents
          },
          quantity: line.quantity
        }
      end
    end
  end
end
