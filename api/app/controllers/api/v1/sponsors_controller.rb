# frozen_string_literal: true

module Api
  module V1
    class SponsorsController < BaseController
      skip_before_action :authenticate_user!, only: [:index, :show, :by_hole]
      skip_around_action :with_tenant_rls_context, only: [:refund]
      before_action :set_tournament
      before_action :authorize_public_tournament_access!, only: [:index, :show, :by_hole]
      before_action :authorize_sponsors_read!, only: [:manage]
      before_action :authorize_tournament_admin!, only: [:create, :update, :destroy, :reorder, :slots, :update_slot]
      before_action :authorize_mark_check_paid!, only: [:mark_check_paid]
      before_action :authorize_org_admin!, only: [:portal_link, :send_portal_invite, :refund]
      before_action -> { require_feature!(:sponsors) }
      before_action :set_sponsor, only: [:show, :update, :destroy, :slots, :update_slot, :portal_link, :send_portal_invite, :mark_check_paid, :refund]
      before_action :require_portal_ready!, only: [:portal_link, :send_portal_invite]

      # GET /api/v1/tournaments/:tournament_id/sponsors
      # Public - get all sponsors grouped by tier
      def index
        @tournament.sponsor_tiers.load
        sponsors = @tournament.sponsors.active.ordered.includes(logo_attachment: :blob)
        tier_keys = @tournament.sponsor_tier_keys

        grouped = tier_keys.each_with_object({}) do |tier, hash|
          tier_sponsors = sponsors.select { |s| s.tier == tier }
          hash[tier] = tier_sponsors.map { |s| sponsor_response(s) } if tier_sponsors.any?
        end

        render json: {
          sponsors: sponsors.map { |s| sponsor_response(s) },
          by_tier: grouped,
          tier_definitions: @tournament.sponsor_tier_list,
          stats: {
            total: sponsors.count,
            title: sponsors.count { |s| s.tier_priority == 0 },
            major: sponsors.count(&:major?),
            hole: sponsors.count(&:hole_sponsor?)
          }
        }
      end

      # GET /api/v1/tournaments/:tournament_id/sponsors/manage
      # Admin - every sponsor (including inactive) with portal fill progress and
      # invite status, plus the tournament settings the sponsor screen needs.
      # Slot counts are aggregated in one grouped query (no per-sponsor N+1).
      def manage
        @tournament.sponsor_tiers.load
        sponsors = @tournament.sponsors.ordered.includes(:sponsor_tier, logo_attachment: :blob).to_a
        slot_stats = SponsorSlot.where(sponsor_id: sponsors.map(&:id)).group(:sponsor_id).pluck(
          :sponsor_id,
          Arel.sql("COUNT(*)"),
          Arel.sql("COUNT(*) FILTER (WHERE TRIM(COALESCE(player_name, '')) <> '')"),
          Arel.sql("MAX(slot_number) FILTER (WHERE TRIM(COALESCE(player_name, '')) <> '')")
        ).to_h { |sponsor_id, total, filled, highest| [sponsor_id, { total: total.to_i, filled: filled.to_i, highest_filled: highest.to_i }] }

        rows = sponsors.map do |sponsor|
          stats = slot_stats.fetch(sponsor.id, { total: 0, filled: 0, highest_filled: 0 })
          admin_sponsor_response(sponsor, filled: stats[:filled], highest_filled: stats[:highest_filled])
        end
        active_rows = rows.select { |row| row[:active] }

        render json: {
          sponsors: rows,
          tier_definitions: @tournament.sponsor_tier_list,
          tournament: {
            id: @tournament.id,
            name: @tournament.name,
            slug: @tournament.slug,
            team_size: [@tournament.team_size.to_i, 1].max,
            handicap_required: @tournament.handicap_required?,
            show_public_sponsors: @tournament.show_public_sponsors,
            sponsor_wall_title: @tournament.sponsor_wall_title,
            public_listed: @tournament.public_listed,
            public_page_url: OrgUrlBuilder.public_url(@tournament.organization, "/#{@tournament.slug}"),
            sponsor_edit_deadline: @tournament.sponsor_edit_deadline&.iso8601,
            course_configs: @tournament.course_configs
          },
          summary: {
            total_sponsors: rows.length,
            active_sponsors: active_rows.length,
            portal_slots_total: active_rows.sum { |row| row[:slot_count].to_i },
            portal_slots_filled: active_rows.sum { |row| [row[:slots_filled], row[:slot_count].to_i].min }
          }
        }
      end

      # POST /api/v1/tournaments/:tournament_id/sponsors/:id/portal_link
      # Admin - returns a direct sponsor portal link to share by text or WhatsApp
      # without sending an email. Reuses a still-valid token (refreshing it to the
      # standard invite expiry) so links already sent keep working. The sponsor
      # still has to confirm their login email before seeing any player data.
      def portal_link
        token = @sponsor.issue_portal_access_token!

        ActivityLog.log(
          admin: current_user,
          action: 'sponsor_portal_link_copied',
          target: @sponsor,
          tournament: @tournament,
          details: "Copied sponsor portal link for #{@sponsor.name}",
          metadata: { sponsor_id: @sponsor.id, expires_at: @sponsor.access_token_expires_at&.iso8601 }
        )

        render json: {
          url: OrgUrlBuilder.sponsor_portal_url(@sponsor, token),
          expires_at: @sponsor.access_token_expires_at&.iso8601,
          portal_link_issued_at: @sponsor.portal_link_issued_at&.iso8601
        }
      end

      # POST /api/v1/tournaments/:tournament_id/sponsors/:id/send_portal_invite
      # Admin - emails the portal link to this one sponsor's login email.
      def send_portal_invite
        token = @sponsor.issue_portal_access_token!
        result = SponsorAccessEmailService.send_access_link(sponsor: @sponsor, token: token)
        result = result.to_h.with_indifferent_access if result.respond_to?(:to_h)
        sent = result.is_a?(Hash) && result[:success]

        ActivityLog.log(
          admin: current_user,
          action: 'sponsor_portal_invite_sent',
          target: @sponsor,
          tournament: @tournament,
          details: sent ? "Emailed sponsor portal invite to #{@sponsor.login_email}" : "Sponsor portal invite email failed for #{@sponsor.login_email}",
          metadata: { sponsor_id: @sponsor.id, success: !!sent, expires_at: @sponsor.access_token_expires_at&.iso8601 }
        )

        if sent
          render json: {
            message: "Portal invite emailed to #{@sponsor.login_email}",
            portal_link_issued_at: @sponsor.portal_link_issued_at&.iso8601
          }
        else
          render json: { error: "The invite email could not be sent. Use Copy Portal Link to share it another way." },
                 status: :unprocessable_entity
        end
      end

      # POST /api/v1/tournaments/:tournament_id/sponsors/:id/mark_check_paid
      # Admin - marks a pending-check sponsor reservation as paid and activates it
      def mark_check_paid
        @sponsor.mark_check_paid!(
          check_number: params[:check_number],
          check_notes: params[:check_notes]
        )

        ActivityLog.log(
          admin: current_user,
          action: 'sponsor_check_paid',
          target: @sponsor,
          tournament: @tournament,
          details: "Marked check paid and activated sponsor #{@sponsor.name}#{@sponsor.check_number.present? ? " (Check ##{@sponsor.check_number})" : ''}",
          metadata: {
            sponsor_id: @sponsor.id,
            invoice_number: @sponsor.invoice_number,
            check_number: @sponsor.check_number,
            check_notes: @sponsor.check_notes,
            amount_cents: @sponsor.payment_amount_cents
          }
        )

        render json: {
          sponsor: admin_sponsor_response(@sponsor.reload),
          message: 'Sponsor check marked paid and activated'
        }
      rescue Sponsor::InvalidCheckPaymentStateError => e
        render json: { error: e.message }, status: :unprocessable_entity
      end

      # GET /api/v1/tournaments/:tournament_id/sponsors/:id
      # Public - get single sponsor
      def show
        render json: { sponsor: sponsor_response(@sponsor) }
      end

      # GET /api/v1/tournaments/:tournament_id/sponsors/by_hole
      # Public - get hole sponsors indexed by course and hole number
      def by_hole
        hole_sponsors = @tournament.sponsors.active.hole_sponsors

        by_hole = @tournament.course_configs.each_with_object({}) do |course, hash|
          holes = (1..course['hole_count'].to_i).each_with_object({}) do |hole, course_hash|
            sponsor = hole_sponsors.find { |s| s.course_key == course['key'] && s.hole_number == hole }
            course_hash[hole] = sponsor_response(sponsor) if sponsor
          end
          hash[course['key']] = holes if holes.any?
        end

        render json: { by_hole: by_hole }
      end

      # POST /api/v1/tournaments/:tournament_id/sponsors
      # Admin - create sponsor
      def create
        sponsor = @tournament.sponsors.build(sponsor_params)

        if sponsor.save
          sponsor.reload
          render json: { sponsor: admin_sponsor_response(sponsor), message: 'Sponsor created' }, status: :created
        else
          render json: { error: sponsor.errors.full_messages.join(', ') }, status: :unprocessable_entity
        end
      end

      # PATCH /api/v1/tournaments/:tournament_id/sponsors/:id
      # Admin - update sponsor
      def update
        if @sponsor.update(sponsor_params)
          @sponsor.reload
          render json: { sponsor: admin_sponsor_response(@sponsor), message: 'Sponsor updated' }
        else
          render json: { error: @sponsor.errors.full_messages.join(', ') }, status: :unprocessable_entity
        end
      end

      # DELETE /api/v1/tournaments/:tournament_id/sponsors/:id
      # Admin - delete sponsor
      def destroy
        @sponsor.destroy
        render json: { message: 'Sponsor deleted' }
      end

      # GET /api/v1/tournaments/:tournament_id/sponsors/:id/slots
      # Admin - get sponsor slots with player details
      def slots
        slots = @sponsor.sponsor_slots.order(:slot_number)
        render json: { slots: slots.map(&:portal_json) }
      end

      # PATCH /api/v1/tournaments/:tournament_id/sponsors/:id/slots/:slot_id
      # Admin - update a sponsor slot (admins bypass deadline)
      def update_slot
        slot = @sponsor.sponsor_slots.find(params[:slot_id])

        attrs = {
          player_name: params[:player_name],
          player_email: params[:player_email],
          player_phone: params[:player_phone],
          confirmed_at: Time.current
        }
        attrs[:tshirt_size] = params[:tshirt_size] if params.key?(:tshirt_size)
        attrs[:handicap] = params[:handicap].presence if params.key?(:handicap)
        slot.assign_attributes(attrs)

        unless slot.valid?
          render json: { error: slot.errors.full_messages.to_sentence }, status: :unprocessable_entity
          return
        end

        changed_fields = []
        changed_fields << :tshirt_size if slot.will_save_change_to_tshirt_size?
        changed_fields << :handicap if slot.will_save_change_to_handicap?

        ActiveRecord::Base.transaction(requires_new: true) do
          slot.save!
          SponsorSlotSyncer.new(@sponsor).sync_slot(slot, changed_fields: changed_fields)
        end

        render json: { slot: slot.reload.portal_json }
      rescue ActiveRecord::RecordInvalid => e
        render json: { error: "Could not save player: #{e.record.errors.full_messages.to_sentence}" }, status: :unprocessable_entity
      end

      # POST /api/v1/tournaments/:tournament_id/sponsors/:id/refund
      # Org-admin only. Processes full or partial Stripe/offline refund and reconciles with webhooks.
      def refund
        organization = nil
        payment_config = nil
        gross = 0
        with_user_rls_context do
          organization = @tournament.organization
          payment_config = organization.effective_payment_config
          gross = @sponsor.payment_amount_cents.to_i
          gross = @sponsor.sponsor_tier&.price_cents.to_i if gross <= 0
        end

        client_key = request.headers["Idempotency-Key"].to_s.strip.presence || params[:idempotency_key].to_s.strip.presence
        if client_key.present? && (prior_op = Payments::StripeReconciler.recorded_operation(@sponsor, client_key))
          updated = Payments::StripeReconciler.apply_admin_refund!(
            record: @sponsor,
            amount_cents: prior_op["amount_cents"].to_i,
            admin: current_user,
            refund_id: prior_op["refund_id"],
            refund_status: prior_op["status"] || "succeeded",
            reason: params[:reason].to_s.strip.presence,
            operation_key: client_key
          )
          serialized = with_user_rls_context { admin_sponsor_response(updated.reload) }
          render json: {
            sponsor: serialized,
            refund: {
              id: prior_op["refund_id"],
              amount_cents: prior_op["amount_cents"].to_i,
              status: prior_op["status"] || "succeeded",
              full_refund: updated.payment_status == "refunded"
            },
            message: updated.payment_status == "refunded" ? "Sponsorship refunded" : "Partial refund processed"
          }
          return
        end

        remaining = [gross - @sponsor.refund_amount_cents.to_i, 0].max

        unless @sponsor.payment_status == "paid" && remaining.positive?
          render json: { error: "Only paid sponsorships with a remaining balance can be refunded." }, status: :unprocessable_entity
          return
        end

        requested_cents = parse_refund_amount_cents(default_cents: remaining)
        if requested_cents == :invalid || requested_cents <= 0 || requested_cents > remaining
          render json: { error: "Refund amount must be an integer between 1 and #{remaining} cents." }, status: :unprocessable_entity
          return
        end

        reason = params[:reason].to_s.strip.presence
        stripe_refund = nil

        if @sponsor.payment_type == "stripe"
          if @sponsor.stripe_payment_intent_id.blank?
            render json: { error: "Cannot refund Stripe sponsorship without a recorded payment intent." }, status: :unprocessable_entity
            return
          end

          adapter = Payments::Resolver.for(organization, config: payment_config)

          if adapter.test_mode? && @sponsor.stripe_payment_intent_id.start_with?("test_")
            stripe_refund = Struct.new(:id, :amount, :status).new("re_test_#{SecureRandom.hex(8)}", requested_cents, "succeeded")
          else
            unless payment_config&.stripe_mode? && adapter.configured?
              render json: { error: "Stripe is not configured for this organization." }, status: :unprocessable_entity
              return
            end

            if @sponsor.stripe_account_origin.present? && adapter.account_origin.present? &&
               @sponsor.stripe_account_origin != adapter.account_origin
              render json: {
                error: "Cannot process automated refund: payment originated on Stripe account '#{@sponsor.stripe_account_origin}', which does not match this organization's active Stripe account ('#{adapter.account_origin}')."
              }, status: :unprocessable_entity
              return
            end

            idempotency_key = client_key ? "sponsor-refund-#{@sponsor.id}-#{client_key}" : "sponsor-refund-#{@sponsor.id}-#{SecureRandom.uuid}"

            begin
              stripe_refund = adapter.create_refund(
                payment_intent: @sponsor.stripe_payment_intent_id,
                amount: requested_cents,
                reason: reason || "requested_by_customer",
                metadata: {
                  organization_id: organization.id.to_s,
                  tournament_id: @tournament.id.to_s,
                  sponsor_id: @sponsor.id.to_s,
                  item_type: "sponsorship",
                  client_operation_key: client_key
                }.compact,
                idempotency_key: idempotency_key
              )
            rescue Stripe::StripeError => e
              Rails.logger.error("Stripe sponsor refund error for sponsor #{@sponsor.id}: #{e.message}")
              render json: { error: "Stripe refund failed: #{e.message}" }, status: :unprocessable_entity
              return
            end
          end
        end

        begin
          updated = Payments::StripeReconciler.apply_admin_refund!(
            record: @sponsor,
            amount_cents: stripe_refund ? stripe_refund.amount.to_i : requested_cents,
            admin: current_user,
            refund_id: stripe_refund&.id,
            refund_status: stripe_refund&.status || "succeeded",
            reason: reason,
            operation_key: client_key
          )
        rescue Payments::StripeReconciler::InvalidRefundError => e
          render json: { error: e.message }, status: :unprocessable_entity
          return
        end

        serialized = with_user_rls_context { admin_sponsor_response(updated.reload) }
        render json: {
          sponsor: serialized,
          refund: {
            id: stripe_refund&.id,
            amount_cents: stripe_refund ? stripe_refund.amount.to_i : requested_cents,
            status: stripe_refund&.status || "succeeded",
            full_refund: updated.payment_status == "refunded"
          },
          message: updated.payment_status == "refunded" ? "Sponsorship refunded" : "Partial refund processed"
        }
      end

      # POST /api/v1/tournaments/:tournament_id/sponsors/reorder
      # Admin - reorder sponsors within a tier
      def reorder
        positions = params[:positions] || []
        
        ActiveRecord::Base.transaction do
          positions.each_with_index do |id, index|
            @tournament.sponsors.find(id).update!(position: index)
          end
        end

        render json: { message: 'Sponsors reordered' }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Sponsor not found' }, status: :not_found
      end

      private

      def set_tournament
        if action_name == "refund"
          with_user_rls_context do
            @tournament = Tournament.includes(:organization).find(params[:tournament_id])
          end
        else
          @tournament = Tournament.find(params[:tournament_id])
        end
      end

      def authorize_public_tournament_access!
        return unless verify_tenant_match!(@tournament.organization_id, status: :not_found, message: 'Tournament not found')

        unless @tournament.public_listed?
          render json: { error: 'Tournament not found' }, status: :not_found
        end
      end

      def authorize_sponsors_read!
        require_any_capability!(:manage_sponsors, :manage_groups, :view_reports, :check_in, tournament: @tournament)
      end

      def authorize_mark_check_paid!
        return unless verify_tenant_match!(@tournament.organization_id, status: :not_found, message: 'Tournament not found')

        require_any_capability!(:manage_sponsors, :manage_finances, tournament: @tournament)
      end

      def authorize_tournament_admin!
        return unless verify_tenant_match!(@tournament.organization_id, status: :not_found, message: 'Tournament not found')

        require_tournament_admin!(@tournament)
      end

      def authorize_org_admin!
        return unless verify_tenant_match!(@tournament.organization_id, status: :not_found, message: 'Tournament not found')

        require_org_admin!(@tournament.organization)
      end

      def set_sponsor
        if action_name == "refund"
          with_user_rls_context do
            @sponsor = @tournament.sponsors.find(params[:id])
          end
        else
          @sponsor = @tournament.sponsors.find(params[:id])
        end
      end

      def require_portal_ready!
        if @tournament.status == 'archived'
          render json: { error: "This event is archived, so sponsor portal links cannot be shared." }, status: :unprocessable_entity
        elsif @sponsor.login_email.blank?
          render json: { error: "Add a portal login email for this sponsor first." }, status: :unprocessable_entity
        elsif !@sponsor.active?
          render json: { error: "Turn this sponsor on (Active) before sharing the portal." }, status: :unprocessable_entity
        end
      end

      def sponsor_params
        params.require(:sponsor).permit(
          :name, :tier, :logo_url, :website_url, :description,
          :course_key, :hole_number, :position, :active, :login_email, :slot_count, :logo
        )
      end

      def sponsor_logo_url(sponsor)
        if sponsor.logo.attached?
          Rails.application.routes.url_helpers.rails_blob_url(
            sponsor.logo,
            host: ENV.fetch('API_URL', request.base_url)
          )
        else
          sponsor.logo_url
        end
      end

      # Public shape: no login emails, slot fill progress, or payment details.
      def sponsor_response(sponsor)
        {
          id: sponsor.id,
          name: sponsor.name,
          tier: sponsor.tier,
          tier_display: sponsor.tier_display,
          logo_url: sponsor_logo_url(sponsor),
          website_url: sponsor.website_url,
          description: sponsor.description,
          course_key: sponsor.course_key,
          course_name: sponsor.course_name,
          hole_number: sponsor.hole_number,
          position: sponsor.position,
          active: sponsor.active,
          major: sponsor.major?,
          display_label: sponsor.display_label
        }
      end

      def admin_sponsor_response(sponsor, filled: nil, highest_filled: nil)
        if filled.nil? || highest_filled.nil?
          filled_slots = sponsor.sponsor_slots.select(&:filled?)
          filled = filled_slots.length if filled.nil?
          highest_filled = filled_slots.map(&:slot_number).max.to_i if highest_filled.nil?
        end

        {
          id: sponsor.id,
          name: sponsor.name,
          tier: sponsor.tier,
          tier_display: sponsor.tier_display,
          logo_url: sponsor_logo_url(sponsor),
          raw_logo_url: sponsor.logo_url,
          has_uploaded_logo: sponsor.logo.attached?,
          website_url: sponsor.website_url,
          description: sponsor.description,
          course_key: sponsor.course_key,
          course_name: sponsor.course_name,
          hole_number: sponsor.hole_number,
          position: sponsor.position,
          active: sponsor.active,
          major: sponsor.major?,
          display_label: sponsor.display_label,
          slot_count: sponsor.slot_count,
          login_email: sponsor.login_email,
          slots_filled: filled,
          highest_filled_slot: highest_filled,
          has_active_portal_link: sponsor.access_token_valid?,
          portal_link_issued_at: sponsor.portal_link_issued_at&.iso8601,
          sponsor_tier_id: sponsor.sponsor_tier_id,
          payment_type: sponsor.payment_type,
          payment_status: sponsor.payment_status,
          payment_method: sponsor.payment_method,
          payment_amount_cents: sponsor.payment_amount_cents,
          refund_amount_cents: sponsor.refund_amount_cents,
          refunded_at: sponsor.refunded_at&.iso8601,
          stripe_refund_id: sponsor.stripe_refund_id,
          dispute_id: sponsor.dispute_id,
          dispute_status: sponsor.dispute_status,
          disputed_at: sponsor.disputed_at&.iso8601,
          invoice_number: sponsor.invoice_number,
          check_number: sponsor.check_number,
          check_notes: sponsor.check_notes,
          invoiced_at: sponsor.invoiced_at&.iso8601,
          paid_at: sponsor.paid_at&.iso8601
        }
      end
    end
  end
end
