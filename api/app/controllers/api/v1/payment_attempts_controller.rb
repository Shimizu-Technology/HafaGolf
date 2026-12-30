# frozen_string_literal: true

module Api
  module V1
    # "Payments to check": what the organizer has to look at before anyone is asked to pay again.
    class PaymentAttemptsController < BaseController
      # The processor is asked outside a database transaction, so each action opens its own tenant scope.
      skip_around_action :with_tenant_rls_context
      before_action :load_tournament

      # GET /api/v1/tournaments/:tournament_id/payment_attempts
      def index
        render json: { payments: with_user_rls_context { rows } }
      end

      # POST /api/v1/tournaments/:tournament_id/payment_attempts/check   (golfer_id or registration_id)
      # Asks Stripe about the open payment page. A payment it finds is saved.
      def check
        with_payments do |payments|
          # The entry is paid, so a page that is still open can only take a second payment.
          if payments.entry.settled?
            next render_result(payments.close_open(reason: "paid"), {
              paid: "Stripe says that page was paid too. The second payment is listed below.",
              closed: "The other payment page is closed. Nobody can pay for this entry twice."
            })
          end

          answer = payments.look
          render_result(answer, {
            paid: "Stripe says this was paid. It's saved.",
            open: "Not paid yet. The payment page is still open, and going back to it is safe.",
            closed: "Not paid. They can pay again."
          })
        end
      end

      # POST /api/v1/tournaments/:tournament_id/payment_attempts/release   (golfer_id or registration_id, account_checked: true)
      # "Not paid. Let them pay again." `attempt_id` is the `id` of the row it was pressed on.
      def release
        unless ActiveModel::Type::Boolean.new.cast(params[:account_checked])
          return render json: { error: "Check the payment account first, then confirm that there is no payment for this entry.", code: "check_account_first" }, status: :unprocessable_entity
        end

        with_payments do |payments|
          answer = payments.release(admin: current_user, attempt_id: params[:attempt_id].presence)
          render_result(answer, {
            closed: "They can pay again.",
            paid: "Stripe says this was paid, so it's saved as paid. They can't pay again.",
            open: "Stripe answered: not paid, and the payment page is still open. They can go back to it, so nothing needed changing.",
            changed: "Nothing was changed. They have gone to pay again since you opened this list. Look for that payment first.",
            still_payable: "Nothing was changed. Someone can still pay on that page until #{closing_time(answer.attempt)}. After that you can let them pay again."
          })
        end
      end

      # POST /api/v1/tournaments/:tournament_id/payment_attempts/:id/reviewed
      def reviewed
        found = with_user_rls_context do
          attempt = PaymentAttempt.where(tournament_id: @tournament.id).needing_review.find_by(id: params[:id])
          next false unless attempt

          attempt.update!(reviewed_at: Time.current, reviewed_by_id: current_user.id, reviewed_by_name: current_user.name.presence || current_user.email)
          ActivityLog.log(admin: current_user, action: "payment_reviewed", target: attempt.golfer || attempt.registration, tournament: @tournament,
                          details: "Looked at a payment that needed checking (#{attempt.review_reason.humanize.downcase})", metadata: { payment_attempt_id: attempt.id })
          true
        end
        return render json: { error: "Payment not found" }, status: :not_found unless found

        render json: { payments: with_user_rls_context { rows } }
      end

      private

      def load_tournament
        with_user_rls_context do
          @tournament = Tournament.includes(:organization).find_by(id: params[:tournament_id])
          next render json: { error: "Tournament not found" }, status: :not_found unless @tournament

          require_capability!(:manage_finances, tournament: @tournament)
          verify_tenant_match!(@tournament.organization_id, status: :forbidden, message: "Forbidden: Cross-organization access denied") unless performed?
        end
      end

      def with_payments
        record = with_user_rls_context do
          if params[:golfer_id].present?
            Golfer.where(tournament_id: @tournament.id).find_by(id: params[:golfer_id])
          else
            Registration.where(tournament_id: @tournament.id).find_by(id: params[:registration_id])
          end
        end
        return render json: { error: "Entry not found" }, status: :not_found unless record

        yield Payments::EntryPayments.for(record, organization_id: @tournament.organization_id)
      end

      def closing_time(attempt) = attempt&.page_closes_at&.in_time_zone("Pacific/Guam")&.strftime("%B %-d at %-I:%M %p (Guam time)")

      def render_result(answer, messages)
        message = messages[answer.code] ||
                  case answer.code
                  when :processing then "Stripe is still processing this payment. Try again in a few minutes."
                  when :retry then "Stripe didn't answer. Nobody was given a page to pay on, so they can press Pay again."
                  else
                    answer.problem == :outside ? "Only your payment account can tell. Look there for this golfer's payment." : "#{answer.problem}. Look in the Stripe account for this golfer's payment."
                  end
        render json: { result: answer.code, message: message, payments: with_user_rls_context { rows } }
      end

      def rows
        attempts = PaymentAttempt.where(tournament_id: @tournament.id).includes(golfer: :registration, registration: [:golfer, :team_members])
        open = attempts.open.order(:created_at).filter_map { |attempt| open_row(attempt) }
        review = attempts.needing_review.order(:paid_at).map { |attempt| row(attempt.golfer || attempt.registration, attempt, state: "review") }
        open + sent_out_before(attempts.open) + review
      end

      # An ordinary open Stripe page needs nobody. It is listed when it can't be read, or when the entry is already paid.
      def open_row(attempt)
        record = attempt.golfer || attempt.registration
        return unless record
        return row(record, attempt, state: "outside") if attempt.external?

        settled = Payments::Entry.for(record).settled?
        return if attempt.problem.blank? && !settled

        row(record, attempt, state: settled ? "still_open" : attempt.processing? ? "processing" : "unreadable")
      end

      # Sent to an outside page before attempts were kept.
      def sent_out_before(open)
        listed_golfers = open.pluck(:golfer_id).compact
        listed_teams = open.pluck(:registration_id).compact
        teams = @tournament.registrations.includes(:team_members, :golfer).where(payment_status: "pending").where.not(registration_status: "cancelled").where.not(id: listed_teams)
        golfers = @tournament.golfers.where(payment_status: "pending").where.not(registration_status: "cancelled").where.not(id: listed_golfers)
        teams = teams.to_a
        golfers = golfers.to_a.reject { |golfer| teams.any? { |team| team.golfer_id == golfer.id } }
        (teams + golfers).reject { |record| Payments::Entry.for(record).settled? }.map { |record| row(record, nil, state: "outside") }
      end

      def row(record, attempt, state:)
        entry = record && Payments::Entry.for(record)
        {
          id: attempt&.id,
          state: state,
          golfer_id: entry&.golfer&.id,
          registration_id: entry&.registration&.id,
          name: entry ? entry.deciding.name : "Deleted entry",
          amount_cents: attempt&.amount_cents || entry&.amount_due_cents,
          started_at: attempt&.created_at&.iso8601,
          page_closes_at: attempt&.page_closes_at&.iso8601,
          problem: attempt&.problem,
          review_reason: (attempt&.review_reason if state == "review"),
          agreed_cents: entry&.agreed_cents,
          paid_cents: attempt&.paid_amount_cents,
          paid_at: attempt&.paid_at&.iso8601,
          payment_reference: attempt&.payment_intent_id || attempt&.checkout_session_id
        }
      end
    end
  end
end
