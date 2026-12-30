module Api
  module V1
    class BaseController < ApplicationController
      include Authenticated
      around_action :with_tenant_rls_context

      # Standardized error handling (Rails evaluates rescue_from in reverse
      # declaration order, so StandardError must be declared first).
      rescue_from StandardError, with: :internal_server_error if Rails.env.production?
      rescue_from ActiveRecord::RecordNotFound, with: :record_not_found
      rescue_from ActiveRecord::RecordInvalid, with: :record_invalid
      rescue_from ActionController::ParameterMissing, with: :parameter_missing
      rescue_from ArgumentError, with: :bad_request_error
      rescue_from PaidAmount::Invalid, with: :amount_not_accepted
      rescue_from PaidAmount::PageOutdated, with: :payment_page_outdated
      rescue_from PaidAmount::Changed, with: :amount_changed
      rescue_from PaidAmount::Unknown, with: :amount_to_check
      rescue_from PaidAmount::EntryChanged, with: :entry_changed
      rescue_from Payments::OpenCheckoutError, with: :close_checkout_and_run_again

      private

      # An action tried to change an entry while someone can still pay for it as it was. Everything the action
      # did has been rolled back and its transaction is over, so the checkout can be closed here, and then the
      # action runs again from the start. If it can't be closed, nothing changes and the organizer is told why.
      def close_checkout_and_run_again(error)
        @closed_checkouts ||= Set.new
        first_try = @closed_checkouts.add?(error.record_key)
        answer = if first_try
                   Payments::EntryPayments.new(error.record_class, error.record_id, error.organization_id).close_open(reason: error.reason.to_s)
                 else
                   Payments::EntryPayments::Answer.new(code: :checking)
                 end

        if answer.code == :closed
          process_action(action_name)
        elsif answer.code != :paid && error.paid_by_hand?
          # The organizer has the money, so it is saved. The page we couldn't close is listed for them.
          Current.open_checkout_allowed = true
          process_action(action_name)
        else
          render json: { error: open_checkout_message(answer), code: answer.code == :paid ? "just_paid_online" : "payment_open" }, status: :conflict
        end
      end

      def open_checkout_message(answer)
        if answer.code == :paid
          "This entry was just paid online with Stripe, so nothing was changed. Reload to see the payment. If you still want to change or cancel the entry, refund it first."
        elsif answer.problem == :outside
          "This golfer was sent to your outside payment page and may have paid there, so nothing was changed. Check that payment account. " \
            "Then, under \"Payments to check\", mark the entry paid or press \"Not paid. Let them pay again\". If you don't see that list, refresh the page."
        elsif answer.code == :processing
          "Stripe is still processing a payment for this entry, so nothing was changed. Try again in a few minutes."
        else
          "This golfer has a Stripe payment page open and it couldn't be closed, so nothing was changed. #{"#{answer.problem}. " if answer.problem}" \
            "Try again in a minute. If it keeps happening, look under \"Payments to check\". If you don't see that list, refresh the page."
        end
      end

      # Standardized error response format
      def render_error(message, status: :bad_request, code: nil, details: nil)
        response = {
          success: false,
          error: {
            message: message,
            code: code || status.to_s.upcase,
            status: Rack::Utils.status_code(status)
          }
        }
        response[:error][:details] = details if details.present?
        
        render json: response, status: status
      end

      def render_success(data = nil, message: nil, status: :ok, meta: nil)
        response = { success: true }
        response[:message] = message if message.present?
        response[:data] = data if data.present?
        response[:meta] = meta if meta.present?
        
        render json: response, status: status
      end

      def record_not_found(exception)
        render_error(
          "The requested resource was not found",
          status: :not_found,
          code: 'NOT_FOUND',
          details: exception.message
        )
      end

      def record_invalid(exception)
        render_error(
          "Validation failed",
          status: :unprocessable_entity,
          code: 'VALIDATION_ERROR',
          details: exception.record.errors.full_messages
        )
      end

      def parameter_missing(exception)
        render_error(
          "Required parameter missing",
          status: :bad_request,
          code: 'MISSING_PARAMETER',
          details: exception.message
        )
      end

      def bad_request_error(exception)
        render_error(
          exception.message,
          status: :bad_request,
          code: 'BAD_REQUEST'
        )
      end

      # The amount an organizer typed. Every way to mark an entry paid by hand reads it here.
      # It counts only if the page says a person typed it. Pages from before that sent $300 nobody typed.
      def typed_amount_cents
        cents = PaidAmount.typed(params[:payment_amount_cents])
        raise PaidAmount::PageOutdated if cents && !ActiveModel::Type::Boolean.new.cast(params[:amount_typed])

        cents
      end

      # What an organizer is told after setting a paid golfer back to unpaid. Nil if this save didn't do that.
      # Payments recorded before agreed prices were kept have none. Then it names the figure, if there is one, and asks them to check.
      def owes_again_message(golfer)
        return unless golfer.saved_change_to_payment_status? && golfer.payment_status == "unpaid" && golfer.payment_status_before_last_save == "paid"

        dollars = ->(cents) { "$#{format('%.2f', cents / 100.0)}" }
        due = golfer.amount_due_cents
        taken = golfer.payment_amount_cents
        by_hand = "take the payment yourself and type the amount."
        undone = " The #{dollars.(taken)} recorded before no longer counts." if taken && taken != due
        return "#{golfer.name} is unpaid again.#{undone} Check the amount: what it owes isn't known, so it can't be paid online. To record it, #{by_hand}" if due.nil?

        known = golfer.agreed_amount_cents.present? || golfer.registration.present?
        why = if golfer.agreed_amount_cents then "the price it had before"
              elsif golfer.registration then "the price saved with its team registration"
              else "what the event charges today"
              end
        message = "#{golfer.name} is unpaid again and owes #{dollars.(due)}, #{why}.#{undone}"
        return message if known || undone.nil?

        "#{message} If another price was agreed, don't send a payment link: #{by_hand}"
      end

      # What the window showed as owed, when nobody typed another amount.
      def shown_amount_cents
        PaidAmount.typed(params[:shown_amount_cents])
      end

      def amount_not_accepted(exception)
        render json: { error: exception.message, errors: [exception.message], code: "invalid_amount" }, status: :unprocessable_entity
      end

      def payment_page_outdated
        message = "This page is out of date, so nothing was saved. Reload it, then record the payment again."
        render json: { error: message, errors: [message], code: "page_outdated" }, status: :conflict
      end

      def amount_to_check(exception)
        render json: { error: exception.message, errors: [exception.message], code: "amount_to_check" }, status: :unprocessable_entity
      end

      def entry_changed
        message = "This entry changed after the page was opened, so nothing was saved. Reload the page and look at its payment again."
        render json: { error: message, errors: [message], code: "page_outdated" }, status: :conflict
      end

      def amount_changed(exception)
        render json: { error: exception.message, errors: [exception.message], code: "amount_changed", amount_due_cents: exception.due_cents }, status: :conflict
      end

      def internal_server_error(exception)
        Rails.logger.error "Internal Server Error: #{exception.message}\n#{exception.backtrace.first(10).join("\n")}"
        
        render_error(
          "An unexpected error occurred",
          status: :internal_server_error,
          code: 'INTERNAL_ERROR'
        )
      end

      # Bulk-load golfer stats for a collection of tournaments in a single query.
      # Sets @golfer_stats ivar so Tournament#golfer_stats skips the per-tournament query.
      def preload_tournament_stats(tournaments)
        return if tournaments.empty?

        ids = tournaments.map(&:id)
        rows = Golfer.where(tournament_id: ids).group(:tournament_id).pluck(
          :tournament_id,
          Arel.sql("COUNT(*) FILTER (WHERE registration_status = 'confirmed')"),
          Arel.sql("COUNT(*) FILTER (WHERE registration_status = 'confirmed' AND payment_type != 'sponsor')"),
          Arel.sql("COUNT(*) FILTER (WHERE registration_status = 'confirmed' AND payment_type = 'sponsor')"),
          Arel.sql("COUNT(*) FILTER (WHERE registration_status = 'confirmed' AND payment_status = 'paid')"),
          Arel.sql("COUNT(*) FILTER (WHERE registration_status = 'confirmed' AND payment_status != 'paid' AND payment_type != 'sponsor')"),
          Arel.sql("COUNT(*) FILTER (WHERE registration_status = 'waitlist')"),
          Arel.sql("COUNT(*) FILTER (WHERE checked_in_at IS NOT NULL)")
        )

        stats_by_id = {}
        rows.each do |row|
          stats_by_id[row[0]] = {
            confirmed: row[1].to_i, public_confirmed: row[2].to_i,
            sponsor_confirmed: row[3].to_i, paid: row[4].to_i,
            pending_payment: row[5].to_i, waitlist: row[6].to_i, checked_in: row[7].to_i
          }
        end

        empty = { confirmed: 0, public_confirmed: 0, sponsor_confirmed: 0,
                  paid: 0, pending_payment: 0, waitlist: 0, checked_in: 0 }

        tournaments.each { |t| t.instance_variable_set(:@golfer_stats, stats_by_id[t.id] || empty) }
      end

      def paginate(collection)
        collection.page(params[:page] || 1).per(params[:per_page] || 25)
      end

      def pagination_meta(collection)
        {
          current_page: collection.current_page,
          total_pages: collection.total_pages,
          total_count: collection.total_count,
          per_page: collection.limit_value
        }
      end

      def require_feature!(feature_key, organization: nil, tournament: nil)
        resolved_tournament = tournament || (defined?(@tournament) ? @tournament : nil)
        resolved_org = organization ||
                       resolved_tournament&.organization ||
                       (defined?(@organization) ? @organization : nil) ||
                       Current.organization

        unless Features.for(resolved_org, resolved_tournament).enabled?(feature_key)
          render json: {
            error: "Feature '#{feature_key}' is disabled for this event",
            feature: feature_key.to_s
          }, status: :forbidden
          return false
        end

        true
      end

      # Parses an optional refund `amount_cents` parameter strictly.
      # - Omitted or nil -> returns `default_cents`
      # - Valid integer (or integer string like "4000") -> returns Integer
      # - Boolean, decimal, blank string, or non-numeric -> returns :invalid
      def parse_refund_amount_cents(default_cents:)
        return default_cents unless params.key?(:amount_cents)

        raw = params[:amount_cents]
        return default_cents if raw.nil?
        return :invalid if raw == true || raw == false
        return raw if raw.is_a?(Integer)

        if raw.is_a?(String)
          trimmed = raw.strip
          return :invalid unless /\A-?\d+\z/.match?(trimmed)

          return trimmed.to_i
        end

        :invalid
      end
    end
  end
end

