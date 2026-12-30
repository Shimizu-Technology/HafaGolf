# frozen_string_literal: true

module Api
  module V1
    class RegistrationsController < BaseController
      PUBLIC_PAYMENT_TYPES = %w[stripe pay_on_day swipe_simple walk_in offline].freeze

      skip_before_action :authenticate_user!, only: [:create, :resume]
      skip_around_action :with_tenant_rls_context, only: [:create, :resume, :refund]

      before_action :set_tournament_for_index, only: [:index]
      before_action :authorize_tournament_volunteer_or_admin!, only: [:index]

      before_action :set_registration, only: [:show, :update, :verify_payment, :update_payment_status, :assign_group, :sync_raffle_tickets, :cancel, :refund]
      before_action :authorize_registration_volunteer_or_admin!, only: [:show, :verify_payment]
      before_action :authorize_registration_admin!, only: [:update, :assign_group, :sync_raffle_tickets]
      before_action :authorize_correction!, only: [:update, :verify_payment], if: :correction?
      before_action :authorize_finances!, only: [:update_payment_status]
      before_action :authorize_registration_org_admin!, only: [:cancel, :refund]

      # GET /api/v1/tournaments/:tournament_id/registrations
      def index
        registrations = @tournament.registrations.includes(:team_members, :group, :sponsor, :employee_number_record, :tournament, golfer_add_ons: :tournament_add_on)

        status_filter = params[:registration_status].presence || params[:status].presence
        registrations = registrations.where(registration_status: status_filter) if status_filter.present?
        registrations = registrations.where(payment_status: params[:payment_status]) if params[:payment_status].present?
        registrations = registrations.where(payment_type: params[:payment_type]) if params[:payment_type].present?

        if params[:search].present?
          term = "%#{params[:search].strip}%"
          registrations = registrations
            .left_outer_joins(:team_members)
            .where(
              "registrations.team_name ILIKE :q OR registrations.contact_name ILIKE :q " \
              "OR registrations.contact_email ILIKE :q OR registrations.contact_phone ILIKE :q " \
              "OR registrations.company ILIKE :q OR team_members.name ILIKE :q " \
              "OR team_members.email ILIKE :q OR team_members.phone ILIKE :q",
              q: term
            )
            .distinct
        end

        registrations = registrations.order(created_at: :desc)
        paginated = paginate(registrations)

        render json: {
          registrations: paginated.map { |reg| RegistrationSerializer.new(reg).as_json },
          capacity_summary: @tournament.capacity_summary,
          meta: pagination_meta(paginated)
        }
      end

      # POST /api/v1/tournaments/:tournament_id/registrations
      # Public registration supporting 1, 2, or 4 players (+ partial teams when allowed)
      #
      # The page says what the golfer agreed to: `entry_for` ("field" or "waitlist") and
      # `expected_total_cents`. If either is no longer true, nothing is saved and the answer is a 409
      # with a `code`, the total as it is now, and the open places. A page that sends neither is an
      # old one still open somewhere: nothing is saved and it is told to refresh.
      def create
        org = resolve_public_organization
        result = nil
        error_response = nil
        tournament_missing = false

        raw_employee_number = params[:employee_number].presence || params.dig(:registration, :employee_number).presence
        requested_employee = ActiveModel::Type::Boolean.new.cast(params[:is_employee]) ||
                             ActiveModel::Type::Boolean.new.cast(params.dig(:registration, :is_employee)) ||
                             raw_employee_number.present?

        run_public_create(org) do |tournament|
          if tournament.nil?
            tournament_missing = true
            next
          end

          employee_pricing_enabled = Features.for(tournament.organization, tournament).enabled?(:employee_pricing)

          if requested_employee && !employee_pricing_enabled
            error_response = {
              error: "Feature 'employee_pricing' is disabled for this event",
              errors: ["Feature 'employee_pricing' is disabled for this event"],
              feature: "employee_pricing",
              status: :forbidden
            }
            next
          end

          if requested_employee && tournament.employee_entry_fee.blank?
            error_response = {
              error: "Employee pricing fee is not configured for this event.",
              errors: ["Employee pricing fee is not configured for this event."],
              status: :unprocessable_entity
            }
            next
          end

          ActiveRecord::Base.transaction(requires_new: true) do
            tournament.lock!

            members_attrs = extract_public_team_members_attributes(tournament.waiver_enabled?)
            incoming_player_count = [members_attrs.size, 1].max

            unless tournament.can_accept_public_registration?(player_count: incoming_player_count)
              message = if !tournament.open? || !tournament.registration_open? || tournament.registration_deadline_passed?
                          "Registration is currently closed."
                        else
                          "Tournament is at capacity."
                        end
              error_response = { errors: [message], status: :unprocessable_entity }
              raise ActiveRecord::Rollback
            end

            if tournament.waiver_enabled? && members_attrs.any? { |member| member["waiver_accepted_at"].blank? }
              error_response = { errors: ["Every player must accept the liability waiver."], status: :unprocessable_entity }
              raise ActiveRecord::Rollback
            end

            employee_record = nil
            if requested_employee
              if raw_employee_number.blank?
                error_response = { errors: ["Employee number is required for employee pricing."], status: :unprocessable_entity }
                raise ActiveRecord::Rollback
              end

              employee_record = EmployeeNumber.find_for_tournament(tournament, raw_employee_number)
              unless employee_record
                error_response = { errors: ["Invalid employee number."], status: :unprocessable_entity }
                raise ActiveRecord::Rollback
              end

              employee_record.lock!
              if employee_record.used?
                error_response = { errors: ["This employee number has already been used."], status: :unprocessable_entity }
                raise ActiveRecord::Rollback
              end
            end

            add_ons_result = AddOns::SelectionBuilder.resolve!(
              tournament: tournament,
              raw_add_ons: params[:add_ons].presence || params.dig(:registration, :add_ons)
            )
            unless add_ons_result.ok?
              error_response = { errors: add_ons_result.errors, status: :unprocessable_entity }
              raise ActiveRecord::Rollback
            end

            attrs = public_registration_attributes(tournament: tournament)
            attrs[:team_members_attributes] = members_attrs
            attrs[:organization_id] = tournament.organization_id
            attrs[:registration_source] = "public"

            registration = tournament.registrations.new(attrs)
            registration.payment_amount_cents = registration.expected_entry_fee_cents(
              player_count_override: incoming_player_count,
              employee_discount: employee_record.present?
            ) + add_ons_result.total_cents

            error_response = agreement_conflict(
              tournament: tournament,
              registration: registration,
              player_count: incoming_player_count,
              add_ons_total_cents: add_ons_result.total_cents
            )
            raise ActiveRecord::Rollback if error_response

            if registration.save
              if add_ons_result.items.any?
                AddOns::SelectionBuilder.attach!(
                  items: add_ons_result.items,
                  tournament: tournament,
                  registration: registration
                )
              end

              if employee_record
                begin
                  employee_record.claim_for_registration!(registration, team_member: registration.captain)
                rescue EmployeeNumber::AlreadyClaimedError
                  error_response = { errors: ["This employee number has already been used."], status: :unprocessable_entity }
                  raise ActiveRecord::Rollback
                end
              end

              registration.generate_payment_token!
              result = {
                registration: registration,
                organization_id: tournament.organization_id,
                amount_due_cents: registration.amount_due_cents,
                capacity_summary: tournament.capacity_summary,
                message: registration.registration_status == "confirmed" ?
                  "Your spot is confirmed!" :
                  "You have been added to the waitlist."
              }
            else
              error_response = { errors: registration.errors.full_messages, status: :unprocessable_entity }
              raise ActiveRecord::Rollback
            end
          end
        end

        if tournament_missing
          render json: { error: "Tournament not found" }, status: :not_found
          return
        end

        if error_response
          body = { errors: error_response[:errors] }
          body[:error] = error_response[:error] if error_response[:error].present?
          body[:feature] = error_response[:feature] if error_response[:feature].present?
          body.merge!(error_response.slice(:code, :quote, :capacity_summary))
          render json: body, status: error_response[:status]
        elsif result
          serialized = TenantContext.with_organization(result[:organization_id]) do
            RegistrationSerializer.new(result[:registration].reload).as_json
          end

          render json: {
            registration: serialized,
            amount_due_cents: result[:amount_due_cents],
            capacity_summary: result[:capacity_summary],
            message: result[:message]
          }, status: :created
        end
      end

      # POST /api/v1/tournaments/:tournament_id/registrations/resume
      # Finds a saved entry again after a reload, by its own payment token and only within its event.
      # Answers with what the page needs to offer payment, and no contact details.
      def resume
        token = params[:payment_token].to_s.strip
        saved = nil
        registration = nil

        run_public_create(resolve_public_organization) do |tournament|
          next if tournament.nil? || token.blank?

          registration = tournament.registrations
                                   .includes(:team_members, :golfer, golfer_add_ons: :tournament_add_on)
                                   .find_by(payment_token: token)
          saved = saved_entry_json(registration) if registration
        end

        # The processor is asked outside the database transaction. If it says a started payment went in, it is saved here.
        if saved && saved[:state] == "unpaid"
          payment = Payments::EntryPayments.for(registration, organization_id: registration.organization_id).look
          saved[:state] = { paid: "paid", checking: "checking", processing: "checking" }.fetch(payment.code, "unpaid")
        end

        response.set_header("Cache-Control", "no-store")
        if saved
          render json: saved
        else
          # The code tells the page this is an answer about the entry, not a missing address.
          render json: { error: "Entry not found", code: "entry_not_found" }, status: :not_found
        end
      end

      # GET /api/v1/registrations/:id
      def show
        render json: {
          registration: RegistrationSerializer.new(@registration).as_json
        }
      end

      # PATCH /api/v1/registrations/:id
      def update
        permitted = admin_update_params
        target_group = nil

        if permitted[:group_id].present?
          target_group = @registration.tournament.groups.find_by(id: permitted[:group_id])
          unless target_group
            render json: { errors: ["Group must belong to the same tournament"] }, status: :unprocessable_entity
            return
          end
        elsif @registration.group_id.present? && permitted[:team_members_attributes].present?
          target_group = @registration.group
        end

        updated = false
        ActiveRecord::Base.transaction(requires_new: true) do
          target_group.lock! if target_group
          # A linked golfer is locked first, in the same order as a payment does.
          Payments::Entry.for(@registration).lock!
          # The amount of a paid team is corrected through verify_payment, which also corrects a linked golfer.
          @registration.check_correction!(PaidAmount.typed(permitted[:payment_amount_cents]), params[:seen_updated_at]) if correction?
          @registration.assign_attributes(permitted)
          @registration.check_payment_edit!(params[:seen_updated_at])
          updated = @registration.save
          raise ActiveRecord::Rollback unless updated

          if @registration.registration_status == "cancelled"
            @registration.release_claimed_employee_numbers!
          end
        end

        if updated
          ActivityLog.log(
            admin: current_user,
            action: "registration_updated",
            target: @registration,
            tournament: @registration.tournament,
            details: "Updated registration #{@registration.display_team_name}"
          )
          render json: {
            registration: RegistrationSerializer.new(@registration.reload).as_json
          }
        else
          render json: { errors: @registration.errors.full_messages }, status: :unprocessable_entity
        end
      end

      # POST /api/v1/registrations/:id/verify_payment
      # Marks a team paid by hand, by the same rule as a golfer. An imported team is paid through its golfer,
      # the record its reports and payment links read. `correction: true` changes the amount of a paid one.
      def verify_payment
        # Only the check-in window from before this release sends `notes`. It sent a payment method without showing it.
        raise PaidAmount::PageOutdated if params.key?(:notes)

        entry = @registration.golfer || @registration
        method = params[:payment_method].presence || "swipe_simple_confirmed"

        accepted = if correction?
                     # The page shows the team's row, so that is the version it sends. Both rows are corrected.
                     @registration.accept_payment!(typed_cents: typed_amount_cents, correction: true, seen_updated_at: params[:seen_updated_at])
                   else
                     entry.verify_payment!(admin: current_user, method: method, notes: params[:payment_notes].presence,
                                           amount_cents: typed_amount_cents, shown_cents: shown_amount_cents,
                                           receipt_number: params[:receipt_number].presence)
                   end

        case accepted
        when :accepted
          ActivityLog.log(
            admin: current_user,
            action: "payment_verified",
            target: @registration,
            tournament: @registration.tournament,
            details: "Verified payment for #{@registration.display_team_name} (#{method})",
            metadata: { payment_amount_cents: entry.payment_amount_cents }
          )

          begin
            entry.create_raffle_tickets!
            entry.create_purchased_raffle_tickets! if entry.is_a?(Golfer)
          rescue => e
            Rails.logger.warn("Failed to create raffle tickets for registration ##{@registration.id}: #{e.message}")
          end
        when :corrected
          ActivityLog.log(
            admin: current_user,
            action: "payment_marked",
            target: @registration,
            tournament: @registration.tournament,
            details: "Corrected the amount paid by #{@registration.display_team_name} to $#{format('%.2f', @registration.payment_amount_cents / 100.0)}",
            metadata: { payment_amount_cents: @registration.payment_amount_cents }
          )
        end

        render json: {
          registration: RegistrationSerializer.new(@registration.reload).as_json,
          # Someone else recorded a payment first. This one wasn't saved, and the page has to say so.
          already_paid: (true if accepted == :already_paid)
        }.compact
      end

      # POST /api/v1/registrations/:id/update_payment_status   (payment_status: "unpaid", seen_updated_at)
      # See PaidAmount#set_unpaid!
      def update_payment_status
        return render json: { error: "Invalid payment status. Must be 'unpaid'" }, status: :unprocessable_entity unless params[:payment_status] == "unpaid"

        unchanged = @registration.set_unpaid!(params[:seen_updated_at]) == :unchanged
        unless unchanged
          ActivityLog.log(
            admin: current_user, action: "payment_updated", target: @registration, tournament: @registration.tournament,
            details: "Changed #{@registration.display_team_name} payment status from paid to unpaid",
            metadata: { previous_status: "paid", new_status: "unpaid", payment_amount_cents: @registration.payment_amount_cents }
          )
        end
        render json: { registration: RegistrationSerializer.new(@registration.reload).as_json, unchanged: (true if unchanged) }.compact
      end

      # POST /api/v1/registrations/:id/assign_group
      def assign_group
        group_id = params[:group_id]

        if group_id.blank?
          previous_group_id = @registration.group_id
          @registration.update!(group_id: nil)

          if previous_group_id.present?
            ActivityLog.log(
              admin: current_user,
              action: "registration_removed_from_group",
              target: @registration,
              tournament: @registration.tournament,
              details: "Removed #{@registration.display_team_name} from group",
              metadata: { previous_group_id: previous_group_id }
            )
          end

          render json: {
            registration: RegistrationSerializer.new(@registration.reload).as_json
          }
          return
        end

        group = @registration.tournament.groups.find_by(id: group_id)
        unless group
          render json: { errors: ["Group must belong to the same tournament"] }, status: :unprocessable_entity
          return
        end

        assigned = false
        error_message = nil

        ActiveRecord::Base.transaction(requires_new: true) do
          group.lock!
          @registration.lock!
          if group.can_add_registration?(@registration)
            @registration.update!(group: group)
            assigned = true
          else
            error_message = "Cannot assign team of #{@registration.player_count} #{'player'.pluralize(@registration.player_count)}: " \
                            "group already has #{group.player_count}/#{group.max_golfers} players"
            raise ActiveRecord::Rollback
          end
        end

        unless assigned
          render json: { errors: [error_message] }, status: :unprocessable_entity
          return
        end

        ActivityLog.log(
          admin: current_user,
          action: "registration_assigned_to_group",
          target: @registration,
          tournament: @registration.tournament,
          details: "Assigned #{@registration.display_team_name} to #{group.starting_position_label}",
          metadata: { group_id: group.id, player_count: @registration.player_count }
        )

        render json: {
          registration: RegistrationSerializer.new(@registration.reload).as_json,
          group: {
            id: group.id,
            group_number: group.group_number,
            player_count: group.player_count,
            max_golfers: group.max_golfers,
            starting_position_label: group.starting_position_label
          }
        }
      end

      # POST /api/v1/registrations/:id/cancel   (seen_updated_at)
      # Cancels a team as a golfer is cancelled. Money that came in stays on record until it is refunded.
      def cancel
        @registration.with_entry_lock do
          raise PaidAmount::Invalid, "Registration already cancelled" if @registration.cancelled?

          @registration.check_page!(params[:seen_updated_at])
          @registration.cancel!(admin: current_user, reason: params[:reason].to_s.strip.presence)
        end

        ActivityLog.log(
          admin: current_user,
          action: "registration_cancelled",
          target: @registration,
          tournament: @registration.tournament,
          details: "Cancelled registration for #{@registration.display_team_name}",
          metadata: { reason: params[:reason].to_s.strip.presence }
        )
        render json: { registration: RegistrationSerializer.new(@registration.reload).as_json }
      end

      # POST /api/v1/registrations/:id/refund   (seen_updated_at, by_hand)
      # Org-admin only. Processes full or partial Stripe/offline refund and reconciles with webhooks.
      # `by_hand: true` is the event page's button. It only records money the organizer gives back, and never asks Stripe.
      def refund
        organization = nil
        payment_config = nil
        with_user_rls_context do
          organization = @registration.organization
          payment_config = organization.effective_payment_config
        end

        client_key = request.headers["Idempotency-Key"].to_s.strip.presence || params[:idempotency_key].to_s.strip.presence
        if client_key.present? && (prior_op = Payments::StripeReconciler.recorded_operation(@registration, client_key))
          begin
            updated = Payments::StripeReconciler.apply_admin_refund!(
              record: @registration,
              amount_cents: prior_op["amount_cents"].to_i,
              admin: current_user,
              refund_id: prior_op["refund_id"],
              refund_status: prior_op["status"] || "succeeded",
              reason: params[:reason].to_s.strip.presence,
              operation_key: client_key
            )
          rescue Payments::StripeReconciler::InvalidRefundError => e
            render json: { error: e.message }, status: :unprocessable_entity
            return
          end
          serialized = with_user_rls_context { RegistrationSerializer.new(updated.reload).as_json }
          render json: {
            registration: serialized,
            refund: {
              id: prior_op["refund_id"],
              amount_cents: prior_op["amount_cents"].to_i,
              status: prior_op["status"] || "succeeded",
              full_refund: updated.payment_status == "refunded"
            },
            message: updated.payment_status == "refunded" ? "Registration refunded" : "Partial refund processed"
          }
          return
        end

        # Before anything is asked of Stripe: is this the payment the page showed?
        by_hand = ActiveModel::Type::Boolean.new.cast(params[:by_hand])
        with_user_rls_context do
          shown = Registration.find(@registration.id)
          shown.with_entry_lock do
            shown.check_page!(params[:seen_updated_at])
            shown.check_manual_refund!(params[:seen_updated_at]) if by_hand
          end
        end

        if @registration.payment_type == "sponsor"
          render json: { error: "Sponsor-funded registrations cannot be refunded here; refund the sponsor record instead." }, status: :unprocessable_entity
          return
        end

        return render json: { error: PaidAmount::COMP_HAS_NO_REFUND }, status: :unprocessable_entity if @registration.paid_comp?

        # The price comes from the event and the extras, which can only be read inside this block.
        gross = with_user_rls_context { @registration.charged_cents || (@registration.expected_entry_fee_cents + @registration.add_ons_total_cents) }
        remaining = [gross - @registration.refund_amount_cents.to_i, 0].max

        unless @registration.payment_status == "paid" && remaining.positive?
          render json: { error: "Only paid registrations with a remaining balance can be refunded." }, status: :unprocessable_entity
          return
        end

        requested_cents = parse_refund_amount_cents(default_cents: remaining)
        if requested_cents == :invalid || requested_cents <= 0 || requested_cents > remaining
          render json: { error: "Refund amount must be an integer between 1 and #{remaining} cents." }, status: :unprocessable_entity
          return
        end

        reason = params[:reason].to_s.strip.presence
        stripe_refund = nil

        # A team that signed up to pay by card can still have paid by hand. That refund is given by hand too.
        if !by_hand && @registration.payment_type == "stripe" && @registration.card_charged?
          adapter = Payments::Resolver.for(organization, config: payment_config)

          if adapter.test_mode? && @registration.stripe_payment_intent_id.start_with?("test_")
            stripe_refund = Struct.new(:id, :amount, :status).new("re_test_#{SecureRandom.hex(8)}", requested_cents, "succeeded")
          else
            unless payment_config&.stripe_mode? && adapter.configured?
              render json: { error: "Stripe is not configured for this organization." }, status: :unprocessable_entity
              return
            end

            if @registration.stripe_account_origin.present? && adapter.account_origin.present? &&
               @registration.stripe_account_origin != adapter.account_origin
              render json: {
                error: "Cannot process automated refund: payment originated on Stripe account '#{@registration.stripe_account_origin}', which does not match this organization's active Stripe account ('#{adapter.account_origin}')."
              }, status: :unprocessable_entity
              return
            end

            idempotency_key = client_key ? "registration-refund-#{@registration.id}-#{client_key}" : "registration-refund-#{@registration.id}-#{SecureRandom.uuid}"

            begin
              stripe_refund = adapter.create_refund(
                payment_intent: @registration.stripe_payment_intent_id,
                amount: requested_cents,
                reason: reason || "requested_by_customer",
                metadata: {
                  organization_id: organization.id.to_s,
                  tournament_id: @registration.tournament_id.to_s,
                  registration_id: @registration.id.to_s,
                  item_type: "registration",
                  client_operation_key: client_key
                }.compact,
                idempotency_key: idempotency_key
              )
            rescue Stripe::StripeError => e
              Rails.logger.error("Stripe registration refund error for registration #{@registration.id}: #{e.message}")
              render json: { error: "Stripe refund failed: #{e.message}" }, status: :unprocessable_entity
              return
            end
          end
        end

        begin
          updated = Payments::StripeReconciler.apply_admin_refund!(
            record: @registration,
            amount_cents: stripe_refund ? stripe_refund.amount.to_i : requested_cents,
            admin: current_user,
            refund_id: stripe_refund&.id,
            refund_status: stripe_refund&.status || "succeeded",
            reason: reason,
            operation_key: client_key
          ) do |locked|
            # Stripe keeps its own record of a card payment. Any other refund needs a page that shows the payment as it is now.
            locked.check_manual_refund!(params[:seen_updated_at]) unless stripe_refund
          end
        rescue Payments::StripeReconciler::InvalidRefundError => e
          render json: { error: e.message }, status: :unprocessable_entity
          return
        end

        serialized = with_user_rls_context { RegistrationSerializer.new(updated.reload).as_json }
        render json: {
          registration: serialized,
          refund: {
            id: stripe_refund&.id,
            amount_cents: stripe_refund ? stripe_refund.amount.to_i : requested_cents,
            status: stripe_refund&.status || "succeeded",
            full_refund: updated.payment_status == "refunded"
          },
          message: updated.payment_status == "refunded" ? "Registration refunded" : "Partial refund processed"
        }
      end

      # POST /api/v1/registrations/:id/sync_raffle_tickets
      def sync_raffle_tickets
        return unless require_feature!(:raffle, tournament: @registration.tournament)

        tickets = @registration.create_raffle_tickets!

        ActivityLog.log(
          admin: current_user,
          action: "raffle_tickets_synced",
          target: @registration,
          tournament: @registration.tournament,
          details: "Synced #{tickets.size} complimentary raffle ticket(s) for #{@registration.display_team_name}",
          metadata: { ticket_count: tickets.size }
        )

        render json: {
          registration: RegistrationSerializer.new(@registration.reload).as_json,
          raffle_tickets: tickets.map do |t|
            {
              id: t.id,
              ticket_number: t.ticket_number,
              registration_id: t.registration_id,
              team_member_id: t.team_member_id,
              purchaser_name: t.purchaser_name,
              purchaser_email: t.purchaser_email,
              purchaser_phone: t.purchaser_phone,
              price_cents: t.price_cents,
              payment_status: t.payment_status
            }
          end
        }
      end

      private

      def set_tournament_for_index
        @tournament = Tournament.includes(:organization, :sponsors).find(params[:tournament_id])
      end

      def set_registration
        if action_name == "refund"
          with_user_rls_context do
            @registration = Registration.includes(:organization, :tournament, :group, :sponsor, :team_members, golfer_add_ons: :tournament_add_on).find(params[:id])
          end
        else
          @registration = Registration.includes(:tournament, :group, :sponsor, :team_members, golfer_add_ons: :tournament_add_on).find(params[:id])
        end
      end

      def authorize_tournament_volunteer_or_admin!
        authorize_volunteer_or_tournament_admin!(@tournament)
        return if performed?

        verify_tenant_match!(@tournament.organization_id, status: :forbidden, message: "Forbidden: Cross-organization access denied")
      end

      def authorize_registration_volunteer_or_admin!
        authorize_volunteer_or_tournament_admin!(@registration.tournament)
        return if performed?

        verify_tenant_match!(@registration.organization_id, status: :forbidden, message: "Forbidden: Cross-organization access denied")
      end

      def authorize_registration_admin!
        require_tournament_admin!(@registration.tournament)
        return if performed?

        verify_tenant_match!(@registration.organization_id, status: :forbidden, message: "Forbidden: Cross-organization access denied")
      end

      def correction? = ActiveModel::Type::Boolean.new.cast(params[:correction]) == true

      # Taking a payment at the desk is one thing. Changing one that is on record takes finance access.
      def authorize_correction! = authorize_finances!

      def authorize_finances!
        require_capability!(:manage_finances, tournament: @registration.tournament)
        return if performed?

        verify_tenant_match!(@registration.organization_id, status: :forbidden, message: "Forbidden: Cross-organization access denied")
      end

      def authorize_registration_org_admin!
        require_org_admin!(@registration.organization)
        return if performed?

        verify_tenant_match!(@registration.organization_id, status: :forbidden, message: "Forbidden: Cross-organization access denied")
      end

      def authorize_volunteer_or_tournament_admin!(tournament)
        return if current_user&.can_manage?(tournament)
        return if current_user&.volunteer_for?(tournament.organization)

        render json: { error: "Forbidden: You do not have access to this tournament" }, status: :forbidden
      end

      def run_public_create(org)
        if org.present?
          TenantContext.with_organization(org) do
            tournament = org.tournaments.find_by(id: params[:tournament_id])
            yield tournament
          end
        else
          tournament = TenantContext.with_closed_access do
            resolve_public_tournament(tournament_id: params[:tournament_id])
          end
          if tournament.present?
            TenantContext.with_organization(tournament.organization) do
              yield tournament
            end
          else
            yield nil
          end
        end
      end

      # Called under the tournament lock, before saving. Nil when the golfer agreed to what would be saved.
      def agreement_conflict(tournament:, registration:, player_count:, add_ons_total_cents:)
        if params[:entry_for].blank? || params[:expected_total_cents].blank?
          return {
            code: "page_outdated",
            errors: ["This page has been updated since you opened it. Refresh it, then fill it in again. Nothing was saved."],
            status: :conflict
          }
        end

        status = tournament.registration_status_for_new_entry(
          player_count: player_count,
          registration_source: "public",
          payment_type: registration.payment_type
        )
        outcome = status == "waitlist" ? "waitlist" : "field"
        asked_for = params[:entry_for].to_s
        total = registration.payment_amount_cents

        code, message =
          if asked_for != outcome
            if outcome == "field"
              ["spot_available", "A spot is open, so this would not be a waitlist entry. Nothing was saved."]
            else
              ["waitlist_only", "Only the waitlist has room for this entry now. Nothing was saved."]
            end
          elsif params[:expected_total_cents].to_s != total.to_s
            ["total_changed", "The total has changed. Nothing was saved."]
          end
        return unless code

        {
          code: code,
          errors: [message],
          quote: {
            entry_fee_cents: total - add_ons_total_cents,
            add_ons_total_cents: add_ons_total_cents,
            total_cents: total
          },
          capacity_summary: tournament.capacity_summary,
          status: :conflict
        }
      end

      def saved_entry_json(registration)
        entry = Payments::Entry.for(registration)
        state =
          if entry.cancelled? then "cancelled"
          elsif entry.paid? then "paid"
          elsif entry.refunded? then "closed"
          elsif entry.waitlist? then "waitlist"
          # Sent to an outside payment page. Only the organizer can see whether it was paid there.
          elsif entry.pending? then "checking"
          # What it owes isn't known, so only the organizer can take the payment.
          elsif entry.amount_due_cents.nil? then "closed"
          else "unpaid"
          end

        {
          state: state,
          registration: {
            id: registration.id,
            registration_status: registration.registration_status,
            payment_status: registration.payment_status,
            payment_amount_cents: registration.amount_due_cents,
            payment_token: registration.payment_token,
            display_team_name: registration.display_team_name,
            add_ons_summary: registration.add_ons_summary,
            team_members: registration.team_members.sort_by { |member| member.position || 99 }
                                      .map { |member| { name: member.name, position: member.position } }
          }
        }
      end

      def public_registration_attributes(tournament: nil)
        raw = params[:registration].is_a?(ActionController::Parameters) ? params[:registration] : params
        permitted = raw.permit(
          :team_name, :team_category,
          :contact_name, :contact_email, :contact_phone, :company, :notes,
          :payment_type, :raffle_tickets_requested, :raffle_bundle_label
        ).to_h.symbolize_keys

        default_type = default_payment_type_for(tournament)

        # Sanitize payment_type for public callers (never allow sponsor/comp override from public endpoint)
        if permitted[:payment_type].present?
          unless PUBLIC_PAYMENT_TYPES.include?(permitted[:payment_type].to_s)
            permitted[:payment_type] = default_type
          end
        else
          permitted[:payment_type] = default_type
        end

        permitted
      end

      def default_payment_type_for(tournament)
        mode = tournament&.organization&.effective_payment_config&.payment_mode
        case mode
        when "offline" then "pay_on_day"
        when "platform_collect", "client_processor" then "stripe"
        else "swipe_simple"
        end
      end

      def extract_public_team_members_attributes(waiver_enabled)
        reg_params = params[:registration].is_a?(ActionController::Parameters) ? params[:registration] : params
        raw_members = reg_params[:team_members] || reg_params[:team_members_attributes] || params[:team_members] || []
        global_waiver = ActiveModel::Type::Boolean.new.cast(params[:waiver_accepted])

        Array(raw_members).each_with_index.filter_map do |entry, idx|
          next unless entry.is_a?(ActionController::Parameters) || entry.is_a?(Hash)

          h = entry.is_a?(ActionController::Parameters) ?
            entry.permit(:name, :email, :phone, :mobile, :company, :address, :tshirt_size, :handicap, :position, :is_captain, :waiver_accepted).to_h :
            entry.stringify_keys.slice("name", "email", "phone", "mobile", "company", "address", "tshirt_size", "handicap", "position", "is_captain", "waiver_accepted")

          waiver_accepted = h.key?("waiver_accepted") ?
            ActiveModel::Type::Boolean.new.cast(h.delete("waiver_accepted")) : global_waiver
          h["waiver_accepted_at"] = Time.current if waiver_enabled && waiver_accepted

          h["position"] = (h["position"].presence || idx + 1).to_i
          h["is_captain"] = idx.zero? if h["is_captain"].nil?
          h
        end
      end

      def admin_update_params
        params.require(:registration).permit(
          :team_name, :team_category,
          :contact_name, :contact_email, :contact_phone, :company, :notes,
          :registration_status, :payment_type, :payment_status, :payment_method,
          :payment_amount_cents, :receipt_number, :payment_notes, :group_id,
          :raffle_tickets_requested, :raffle_bundle_label,
          team_members_attributes: [
            :id, :position, :is_captain, :name, :email, :phone, :mobile,
            :company, :address, :tshirt_size, :handicap, :waiver_accepted_at, :_destroy
          ]
        )
      end
    end
  end
end
