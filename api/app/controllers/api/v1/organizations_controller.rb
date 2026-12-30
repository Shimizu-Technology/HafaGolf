# frozen_string_literal: true

module Api
  module V1
    class OrganizationsController < BaseController
      skip_before_action :authenticate_user!, only: [:show, :tournaments, :tournament]
      skip_around_action :with_tenant_rls_context, only: [:show, :tournaments, :tournament]

      # GET /api/v1/organizations/:slug
      # Public endpoint - returns organization info
      def show
        organization = Organization.find_by_slug!(params[:slug])
        tournament_count = TenantContext.with_organization(organization) { organization.tournament_count }
        payment_config = organization.effective_payment_config
        
        render json: {
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          description: organization.description,
          logo_url: organization.logo_url,
          reversed_logo_url: organization.reversed_logo_url,
          show_homepage_sponsors: organization.show_homepage_sponsors,
          primary_color: organization.primary_color,
          banner_url: organization.banner_url,
          contact_email: organization.contact_email,
          contact_phone: organization.contact_phone,
          website_url: organization.website_url,
          primary_host: organization.primary_host,
          payment_mode: payment_config.payment_mode,
          processor_provider: payment_config.processor_provider,
          offseason_enabled: organization.offseason_enabled,
          offseason_title: organization.offseason_title,
          offseason_message: organization.offseason_message,
          offseason_cta_label: organization.offseason_cta_label,
          offseason_cta_url: organization.offseason_cta_url,
          settings: organization.settings || {},
          homepage_config: organization.homepage_config || {},
          features: Features.for(organization).to_h,
          tournament_count: tournament_count
        }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # GET /api/v1/organizations/:slug/tournaments
      # Public endpoint - returns organization's public tournaments
      def tournaments
        organization = Organization.find_by_slug!(params[:slug])
        loaded = TenantContext.with_organization(organization) do
          list = organization.tournaments
                             .includes(:organization, :sponsors)
                             .where(public_listed: true)
                             .where(status: %w[open closed in_progress completed])
                             .order(event_date: :desc)
                             .to_a

          preload_tournament_stats(list) if list.any?
          list
        end

        render json: loaded, each_serializer: TournamentSerializer
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # GET /api/v1/organizations/:slug/tournaments/:tournament_slug
      # Public endpoint - returns specific tournament with sponsors
      def tournament
        organization = Organization.find_by_slug!(params[:slug])
        tournament_data = TenantContext.with_organization(organization) do
          tournament = organization.tournaments.where(public_listed: true).find_by!(slug: params[:tournament_slug])
          
          # Get active sponsors grouped by tier
          public_sponsors = tournament.show_public_sponsors? ? tournament.sponsors.active.ordered : tournament.sponsors.none
          sponsors = public_sponsors.includes(logo_attachment: :blob).map do |s|
            logo = if s.logo.attached?
                     Rails.application.routes.url_helpers.rails_blob_url(
                       s.logo,
                       host: ENV.fetch('API_URL', request.base_url)
                     )
                   else
                     s.logo_url
                   end

            {
              id: s.id,
              name: s.name,
              tier: s.tier,
              tier_display: s.tier_display,
              logo_url: logo,
              website_url: s.website_url,
              description: s.description,
              course_key: s.course_key,
              course_name: s.course_name,
              hole_number: s.hole_number,
              display_label: s.display_label,
              major: s.major?
            }
          end

          # Render tournament with sponsors
          data = TournamentSerializer.new(tournament).as_json
          data[:sponsors] = sponsors
          data
        end
        
        render json: tournament_data
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Tournament not found' }, status: :not_found
      end

      # GET /api/v1/admin/organizations
      # Returns organizations the current user can access
      def index
        organizations = current_user.accessible_organizations.includes(:organization_domains).order(:name)
        render json: organizations.map { |org| organization_response(org) }
      end

      # POST /api/v1/admin/organizations
      # Super-admin endpoint - create a new organization (with optional primary domain & initial admin)
      def create
        require_super_admin!
        return if performed?

        organization = Organization.new(organization_params)
        primary_domain_host = params.dig(:organization, :primary_domain).presence || params[:primary_domain].presence
        initial_admin_email = (params.dig(:organization, :admin_email).presence || params[:admin_email].presence)&.strip&.downcase

        ActiveRecord::Base.transaction(requires_new: true) do
          organization.save!

          if primary_domain_host.present?
            organization.organization_domains.create!(
              hostname: primary_domain_host,
              is_primary: true
            )
          end

          if initial_admin_email.present?
            user = User.find_by("LOWER(email) = ?", initial_admin_email) || User.create!(
              email: initial_admin_email,
              clerk_id: "pending_#{Digest::SHA256.hexdigest(initial_admin_email)[0..23]}",
              role: "org_admin"
            )
            organization.add_admin(user)
          end
        end

        render json: organization_response(organization.reload), status: :created
      rescue ActiveRecord::RecordInvalid => e
        render json: { errors: e.record.errors.full_messages }, status: :unprocessable_entity
      rescue ActiveRecord::RecordNotUnique
        render json: { errors: ["Organization slug, domain, or admin email is already taken."] }, status: :unprocessable_entity
      end

      # DELETE /api/v1/admin/organizations/:slug
      # Super-admin endpoint - delete an organization (blocked if tournaments exist)
      def destroy
        require_super_admin!
        return if performed?

        organization = Organization.find_by_slug!(params[:slug])
        if organization.destroy
          head :no_content
        else
          render json: { errors: organization.errors.full_messages }, status: :unprocessable_entity
        end
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # GET /api/v1/admin/organizations/:slug/domains
      def domains
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        render json: {
          domains: organization.organization_domains.primary_first.map { |d| domain_response(d) }
        }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # POST /api/v1/admin/organizations/:slug/domains
      def create_domain
        require_super_admin!
        return if performed?

        organization = Organization.find_by_slug!(params[:slug])
        domain = nil

        organization.with_lock do
          domain = organization.organization_domains.build(domain_params)
          domain.is_primary = true if organization.organization_domains.empty?

          unless domain.save
            return render json: { errors: domain.errors.full_messages }, status: :unprocessable_entity
          end
        end

        render json: { domain: domain_response(domain) }, status: :created
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      rescue ActiveRecord::RecordNotUnique
        render json: { errors: ["Domain hostname or primary domain conflict. Please try again."] }, status: :unprocessable_entity
      end

      # PATCH /api/v1/admin/organizations/:slug/domains/:domain_id
      def update_domain
        require_super_admin!
        return if performed?

        organization = Organization.find_by_slug!(params[:slug])
        domain = nil

        organization.with_lock do
          domain = organization.organization_domains.find(params[:domain_id])
          permitted = domain_params

          if domain.is_primary? && permitted.key?(:is_primary) && !ActiveModel::Type::Boolean.new.cast(permitted[:is_primary])
            return render json: {
              errors: ["Cannot unset the primary domain. Promote another domain to primary first."]
            }, status: :unprocessable_entity
          end

          unless domain.update(permitted)
            return render json: { errors: domain.errors.full_messages }, status: :unprocessable_entity
          end
        end

        render json: { domain: domain_response(domain) }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Domain not found' }, status: :not_found
      rescue ActiveRecord::RecordNotUnique
        render json: { errors: ["Domain hostname or primary domain conflict. Please try again."] }, status: :unprocessable_entity
      end

      # DELETE /api/v1/admin/organizations/:slug/domains/:domain_id
      def destroy_domain
        require_super_admin!
        return if performed?

        organization = Organization.find_by_slug!(params[:slug])

        organization.with_lock do
          domain = organization.organization_domains.find(params[:domain_id])
          was_primary = domain.is_primary?
          domain.destroy!

          if was_primary
            next_primary = organization.organization_domains.order(created_at: :asc).first
            next_primary&.update!(is_primary: true)
          end
        end

        head :no_content
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Domain not found' }, status: :not_found
      rescue ActiveRecord::RecordNotUnique
        render json: { errors: ["Domain update conflicted with another request. Please try again."] }, status: :unprocessable_entity
      end

      # GET /api/v1/admin/organizations/:slug/features
      def features
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        render json: features_response(organization)
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # GET /api/v1/admin/organizations/:slug/payment_config
      def payment_config
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        config = organization.effective_payment_config
        render json: {
          payment_config: config.safe_as_json(api_base_url: request.base_url),
          can_edit_platform_fees: current_user.super_admin?
        }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # PATCH /api/v1/admin/organizations/:slug/payment_config
      def update_payment_config
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        raw = params.require(:payment_config)
        fee_keys = %w[platform_fee_flat_cents platform_fee_per_registrant_cents platform_fee_cap_cents]
        if !current_user.super_admin? && fee_keys.any? { |k| raw.key?(k) }
          return render json: { error: "Only platform super admins can modify platform fee terms" }, status: :forbidden
        end

        config = organization.organization_payment_config || organization.build_organization_payment_config

        if !current_user.super_admin?
          requested_mode = raw[:payment_mode].to_s.strip.downcase
          if requested_mode == "platform_collect" && config.payment_mode != "platform_collect"
            return render json: { error: "Only platform super admins can enable platform_collect mode" }, status: :forbidden
          end
          if raw.key?(:test_mode) && ActiveModel::Type::Boolean.new.cast(raw[:test_mode]) != config.test_mode
            return render json: { error: "Only platform super admins can modify test_mode" }, status: :forbidden
          end
        end

        allowed = %i[
          payment_mode processor_provider
          external_checkout_url external_walkin_url external_donation_url
          payout_payee_name payout_bank_name payout_notes
        ]
        allowed += %i[test_mode platform_fee_flat_cents platform_fee_per_registrant_cents platform_fee_cap_cents] if current_user.super_admin?
        attrs = raw.permit(*allowed).to_h

        target_mode = (attrs["payment_mode"].presence || config.payment_mode || "offline").to_s.strip.downcase

        if target_mode == "client_processor"
          attrs["encrypted_public_key"] = nil if ActiveModel::Type::Boolean.new.cast(raw[:clear_public_key])
          attrs["encrypted_secret_key"] = nil if ActiveModel::Type::Boolean.new.cast(raw[:clear_secret_key])
          attrs["encrypted_webhook_secret"] = nil if ActiveModel::Type::Boolean.new.cast(raw[:clear_webhook_secret])

          attrs["encrypted_public_key"] = raw[:public_key].to_s.strip if raw[:public_key].present?
          attrs["encrypted_secret_key"] = raw[:secret_key].to_s.strip if raw[:secret_key].present?
          attrs["encrypted_webhook_secret"] = raw[:webhook_secret].to_s.strip if raw[:webhook_secret].present?
        else
          # Clear client credentials & webhook token when leaving client_processor mode
          attrs.merge!(OrganizationPaymentConfig.clear_client_credentials_attrs)
        end

        if config.update(attrs)
          ActivityLog.log(
            admin: current_user,
            action: "settings_updated",
            target: organization,
            organization: organization,
            details: "Updated payment configuration (mode: #{config.payment_mode}, provider: #{config.processor_provider})",
            metadata: {
              payment_mode: config.payment_mode,
              processor_provider: config.processor_provider,
              test_mode: config.test_mode
            }
          )
          render json: {
            payment_config: config.safe_as_json(api_base_url: request.base_url),
            can_edit_platform_fees: current_user.super_admin?
          }
        else
          render json: { errors: config.errors.full_messages }, status: :unprocessable_entity
        end
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # POST /api/v1/admin/organizations/:slug/payment_config/rotate_webhook_token
      def rotate_webhook_token
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        config = organization.organization_payment_config
        unless config&.client_processor?
          return render json: { error: "Webhook token rotation is only available in client_processor mode" }, status: :unprocessable_entity
        end

        config.rotate_webhook_endpoint_token!
        ActivityLog.log(
          admin: current_user,
          action: "settings_updated",
          target: organization,
          organization: organization,
          details: "Rotated client processor webhook endpoint token"
        )
        render json: {
          payment_config: config.safe_as_json(api_base_url: request.base_url),
          can_edit_platform_fees: current_user.super_admin?
        }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # PATCH /api/v1/admin/organizations/:slug/features
      def update_features
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        org_input = if params.key?(:organization_features)
                      normalize_feature_input(params[:organization_features])
                    elsif params[:tournament_id].blank? && params.key?(:features)
                      normalize_feature_input(params[:features])
                    end

        tournament_input = if params[:tournament_id].present?
                             raw_t = params.key?(:tournament_features) ? params[:tournament_features] : params[:features]
                             normalize_feature_input(raw_t)
                           end

        if org_input.nil? && tournament_input.nil?
          return render json: { error: 'No feature updates provided', errors: ['No feature updates provided'] },
                        status: :unprocessable_entity
        end

        validation_errors = []
        if org_input == :invalid
          validation_errors << 'Organization features payload must be an object'
        elsif org_input.present?
          validation_errors.concat(GolfFeaturesCatalog.validate_overrides(org_input, scope: :organization))
        end

        tournament = nil
        if params[:tournament_id].present?
          tournament = organization.tournaments.find(params[:tournament_id])
          if tournament_input == :invalid
            validation_errors << 'Tournament features payload must be an object'
          elsif tournament_input.present?
            validation_errors.concat(GolfFeaturesCatalog.validate_overrides(tournament_input, scope: :tournament))
          end
        end

        if validation_errors.any?
          return render json: { error: validation_errors.join(', '), errors: validation_errors },
                        status: :unprocessable_entity
        end

        ActiveRecord::Base.transaction do
          if org_input.is_a?(Hash) && org_input.any?
            settings = (organization.settings || {}).deep_dup
            existing_features = settings['features'].is_a?(Hash) ? settings['features'].deep_dup : {}

            org_input.each do |key, value|
              if value.nil?
                existing_features.delete(key)
              else
                existing_features[key] = value
              end
            end

            settings['features'] = existing_features
            org_updates = { settings: settings }

            if org_input.key?('offseason_mode')
              org_updates[:offseason_enabled] = org_input['offseason_mode'].nil? ? GolfFeaturesCatalog.default_for(:offseason_mode) : org_input['offseason_mode']
            end

            organization.update!(org_updates)
          end

          if tournament.present? && tournament_input.is_a?(Hash) && tournament_input.any?
            # The whole config is written back, so read it under the lock.
            tournament.lock!
            config = (tournament.config || {}).deep_dup
            existing_features = config['features'].is_a?(Hash) ? config['features'].deep_dup : {}

            tournament_input.each do |key, value|
              if value.nil?
                existing_features.delete(key)
              else
                existing_features[key] = value
              end
            end

            config['features'] = existing_features
            tournament_updates = { config: config }

            if tournament_input.key?('raffle')
              # When clearing a tournament override to nil ("inherit"), set legacy raffle_enabled = true
              # so Features#compute_resolved defers cleanly to the organization setting even if the org
              # later re-enables raffle.
              tournament_updates[:raffle_enabled] = tournament_input['raffle'].nil? ? true : tournament_input['raffle']
            end

            tournament.update!(tournament_updates)
          end
        end

        render json: features_response(organization.reload)
      rescue ActiveRecord::RecordNotFound => e
        message = e.model == 'Tournament' ? 'Tournament not found' : 'Organization not found'
        render json: { error: message }, status: :not_found
      rescue ActiveRecord::RecordInvalid => e
        render json: { error: e.record.errors.full_messages.join(', '), errors: e.record.errors.full_messages },
               status: :unprocessable_entity
      end

      # PATCH /api/v1/admin/organizations/:slug
      # Admin endpoint - update organization settings
      def update
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        attrs = organization_params.to_h
        if attrs.key?('settings') && attrs['settings'].is_a?(Hash)
          incoming_settings = attrs['settings'].deep_stringify_keys
          # /admin/organizations/:slug/features is the sole owner of settings["features"];
          # strip incoming features so generic settings saves cannot clobber concurrent feature edits.
          incoming_settings.delete('features')
          if organization.settings.is_a?(Hash) && organization.settings.key?('features')
            incoming_settings['features'] = organization.settings['features']
          end
          attrs['settings'] = incoming_settings
        end

        if attrs.key?('offseason_enabled')
          offseason_value = ActiveModel::Type::Boolean.new.cast(attrs['offseason_enabled'])
          current_settings = (attrs['settings'] || organization.settings || {}).deep_dup.deep_stringify_keys
          if current_settings['features'].is_a?(Hash) && current_settings['features'].key?('offseason_mode')
            current_settings['features'] = current_settings['features'].merge('offseason_mode' => offseason_value)
            attrs['settings'] = current_settings
          end
        end

        if organization.update(attrs)
          render json: organization_response(organization)
        else
          render json: { errors: organization.errors.full_messages }, status: :unprocessable_entity
        end
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # GET /api/v1/admin/organizations/:slug/tournaments
      # Admin/volunteer endpoint - returns accessible tournaments with stats
      def admin_tournaments
        organization = Organization.find_by_slug!(params[:slug])
        require_any_capability!(
          :check_in, :raffle_sell, :enter_scores, :manage_golfers,
          :manage_groups, :manage_sponsors, :view_reports, :manage_finances,
          :manage_settings, :manage_team,
          organization: organization
        )
        return if performed?

        can_view_finances = current_user.can?(:view_reports, organization: organization) ||
                            current_user.can?(:manage_finances, organization: organization)
        membership = current_user.super_admin? ? nil : current_user.membership_for(organization)
        tournaments_scope = organization.tournaments
        if membership && !membership.admin? && membership.scoped_tournament_ids.present?
          tournaments_scope = tournaments_scope.where(id: membership.scoped_tournament_ids)
        end

        loaded = tournaments_scope
                              .left_joins(:golfers)
                              .select(
                                "tournaments.*",
                                "SUM(CASE WHEN golfers.registration_status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed_count",
                                "SUM(CASE WHEN golfers.registration_status = 'confirmed' AND golfers.payment_status != 'paid' AND COALESCE(golfers.payment_type, '') != 'sponsor' THEN 1 ELSE 0 END) AS pending_count",
                                "(SELECT COALESCE(SUM(sponsors.slot_count), 0) / 2 FROM sponsors WHERE sponsors.tournament_id = tournaments.id AND sponsors.active = true) AS sponsor_teams_count"
                              )
                              .group("tournaments.id")
                              .order(event_date: :desc)
                              .to_a

        tournament_ids = loaded.map(&:id)
        golfer_rows = Golfer.where(tournament_id: tournament_ids).pluck(:tournament_id, :id, :registration_status, :payment_status, :payment_type, :payment_method, :payment_amount_cents)
        bridged_golfer_ids_by_tournament = golfer_rows.group_by(&:first).transform_values { |rows| rows.to_set(&:second) }
        # Money that came in counts until it is given back, also when the entry was cancelled since. The event page
        # and every report count it the same way.
        paid_golfer_rows_by_tournament = golfer_rows.select { |(_, _, _, paid)| paid == "paid" }.group_by(&:first)
        filled_in = Golfer.where(tournament_id: tournament_ids, payment_status: "paid", payment_amount_cents: Golfer::OLD_WINDOW_CENTS)
                          .includes({ tournament: :organization }, :golfer_add_ons).to_a
        Golfer.preload_payment_log(filled_in)
        to_confirm = filled_in.select(&:filled_in_amount?).to_set(&:id)
        reg_rows_by_tournament = Registration.where(tournament_id: tournament_ids)
                                             .where("registrations.registration_status = 'confirmed' OR registrations.payment_status = 'paid'")
                                             .pluck(:tournament_id, :golfer_id, :payment_status, :payment_type, :payment_method, :payment_amount_cents)
                                             .group_by(&:first)

        comps = [Golfer, Registration.without_golfer].map { |entries| entries.counted_comps.where(tournament_id: tournament_ids).group(:tournament_id).count }

        tournament_data = loaded.map do |t|
          golfer_ids = bridged_golfer_ids_by_tournament.fetch(t.id, Set.new)
          standalone_regs = reg_rows_by_tournament.fetch(t.id, []).reject { |(_, gid)| gid.present? && golfer_ids.include?(gid) }

          capacity_summary = t.capacity_summary
          confirmed_count = capacity_summary[:confirmed_units].to_i
          reg_pending = standalone_regs.count { |(_, _, ps, pt)| ps != "paid" && pt.to_s != "sponsor" }
          pending_count = t.read_attribute(:pending_count).to_i + reg_pending
          paid_rows = paid_golfer_rows_by_tournament.fetch(t.id, []).map { |(_, id, _, _, type, method, cents)| [type, method, (cents unless to_confirm.include?(id))] } +
                      standalone_regs.filter_map { |(_, _, paid, type, method, cents)| [type, method, cents] if paid == "paid" }
          tournament_revenue = paid_rows.sum do |type, method, cents|
            PaidAmount.booked(amount_cents: cents, payment_status: "paid", payment_type: type, payment_method: method, entry_fee: t.entry_fee)
          end
          comp_count = comps.sum { |counts| counts.fetch(t.id, 0) }
          sponsor_teams = t.read_attribute(:sponsor_teams_count).to_i

          row = {
            id: t.id,
            name: t.name,
            slug: t.slug,
            year: t.year,
            edition: t.edition,
            organization_id: t.organization_id,
            organization_slug: organization.slug,
            date: t.event_date,
            event_type: t.event_type,
            status: t.status,
            registration_count: confirmed_count,
            confirmed_count: confirmed_count,
            capacity_summary: capacity_summary,
            pending_count: pending_count,
            capacity: t.max_capacity,
            sponsor_reserved_teams: sponsor_teams,
            walkin_fee: t.walkin_fee,
            walk_in_price_cents: t.walk_in_price_cents,
            waiver_enabled: t.waiver_enabled != false,
            swipe_simple_url: t.swipe_simple_url,
            walkin_swipe_simple_url: t.walkin_swipe_simple_url,
            entry_fee_display: t.entry_fee_display,
            formatted_entry_fee_display: t.formatted_entry_fee_display,
            raffle_enabled: t.raffle_enabled,
            features: Features.for(organization, t).to_h,
            feature_overrides: Features.for(organization, t).tournament_overrides
          }
          row.merge!(revenue: tournament_revenue, comp_count: comp_count) if can_view_finances
          row
        end

        total_registrations = tournament_data.sum { |td| td[:registration_count].to_i }
        active_count = loaded.count { |t| %w[open in_progress].include?(t.status) }

        stats = {
          total_tournaments: loaded.size,
          active_tournaments: active_count,
          total_registrations: total_registrations
        }
        if can_view_finances
          stats[:total_revenue] = tournament_data.sum { |td| td[:revenue].to_i }
          stats[:total_comps] = tournament_data.sum { |td| td[:comp_count] }
        end

        render json: { tournaments: tournament_data, stats: stats }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # GET /api/v1/admin/organizations/:slug/tournaments/:tournament_slug
      # Admin/volunteer endpoint - returns tournament details with golfers (financial totals stripped without view_reports)
      def admin_tournament
        organization = Organization.find_by_slug!(params[:slug])
        tournament = organization.tournaments.includes(:organization, :sponsors).find_by!(slug: params[:tournament_slug])
        require_any_capability!(
          :check_in, :raffle_sell, :enter_scores, :manage_golfers,
          :manage_groups, :manage_sponsors, :view_reports, :manage_finances,
          :manage_settings, :manage_team,
          tournament: tournament
        )
        return if performed?

        amounts_view = EntryAmounts.view_for(current_user, tournament)
        can_view_finances = amounts_view == :all

        golfers = tournament.golfers.includes(:group, :sponsor, :employee_number_record, :card_payments, :open_outside_payments, golfer_add_ons: :tournament_add_on,
                                              registration: [:tournament, :card_payments, :open_outside_payments, :team_members, :employee_number_record, :golfer_add_ons]).order(created_at: :desc).to_a

        # Teams from the sign-up form. They count with the golfers, and are listed for taking their payment.
        teams = tournament.registrations.without_golfer.includes(:tournament, :team_members, :card_payments, :golfer_add_ons, :employee_number_record).order(created_at: :desc).to_a
        entries = golfers + teams

        hole_labels = bulk_hole_position_labels(tournament.id, golfers)
        Golfer.preload_payment_log(golfers)

        counts_by_registration = entries.group_by(&:registration_status).transform_values(&:count)

        active_entries = entries.reject { |g| g.registration_status == 'cancelled' }
        confirmed_entries = active_entries.select { |g| g.registration_status == 'confirmed' }
        confirmed_and_paid = confirmed_entries.count { |g| g.payment_status == 'paid' || g.payment_type == 'sponsor' }
        confirmed_pending = confirmed_entries.count { |g| g.payment_status != 'paid' && g.payment_type != 'sponsor' }
        confirmed_paid = confirmed_entries.count { |g| g.payment_status == 'paid' }

        confirmed_count = counts_by_registration.fetch('confirmed', 0)
        sponsor_confirmed = confirmed_entries.count { |g| g.payment_type == 'sponsor' }
        public_confirmed = confirmed_count - sponsor_confirmed

        checked_in = golfers.count { |g| g.checked_in_at.present? } + teams.count { |team| team.team_members.any? && team.team_members.all?(&:checked_in?) }

        # Pre-set stats so TournamentSerializer doesn't fire additional queries
        tournament.instance_variable_set(:@golfer_stats, {
          confirmed: confirmed_count,
          public_confirmed: public_confirmed,
          sponsor_confirmed: sponsor_confirmed,
          paid: confirmed_paid,
          pending_payment: confirmed_pending,
          waitlist: counts_by_registration.fetch('waitlist', 0),
          checked_in: checked_in
        })

        stats = {
          total_registrations: active_entries.count,
          registered: confirmed_count,
          confirmed: confirmed_and_paid,
          pending_payment: confirmed_pending,
          public_confirmed: public_confirmed,
          sponsor_confirmed: sponsor_confirmed,
          waitlisted: counts_by_registration.fetch('waitlist', 0),
          cancelled: counts_by_registration.fetch('cancelled', 0),
          paid: confirmed_paid,
          checked_in: checked_in,
          max_capacity: tournament.max_capacity,
          sponsor_reserved_teams: tournament.sponsor_reserved_teams,
          public_capacity: tournament.public_capacity,
          capacity_remaining: tournament.capacity_remaining,
          public_capacity_remaining: tournament.public_capacity_remaining,
          at_capacity: tournament.at_capacity?,
          public_at_capacity: tournament.public_at_capacity?
        }
        if can_view_finances
          stats[:revenue] = entries.select { |g| g.payment_status == 'paid' }.sum(&:booked_amount_cents)
          stats[:comp] = entries.count(&:counted_comp?)
        end

        golfer_fields = [
          :id, :name, :email, :phone, :company, :registration_status,
          :payment_status, :payment_method, :payment_type, :checked_in_at, :created_at, :updated_at,
          :paid_at, :payment_verified_by_name, :payment_verified_at,
          :checked_in_by_name, :payment_notes, :receipt_number,
          :partner_name, :partner_email, :partner_phone,
          :team_name, :team_category, :registration_source, :group_id,
          :sponsor_id, :sponsor_name, :notes,
          :waiver_accepted_at, :raffle_tickets_requested,
          :is_employee, :employee_number_record_id
        ]
        golfer_fields.push(:payment_amount_cents, :refund_amount_cents) if can_view_finances

        render json: {
          tournament: TournamentSerializer.new(tournament).as_json,
          golfers: golfers.map { |g|
            row = g.as_json(only: golfer_fields).merge(
              "last_name" => g.last_name,
              "waiver_signed" => g.waiver_accepted_at.present?,
              "employee_number" => g.employee_number,
              "expected_entry_fee_cents" => g.expected_entry_fee_cents,
              "hole_position_label" => hole_labels[g.id],
              "starting_hole_description" => g.group&.starting_hole_description,
              "sponsor_display_name" => g.sponsor_name.presence || g.sponsor&.name,
              "add_ons_summary" => g.add_ons_summary,
              "card_charged" => g.card_payment_on_record?,
              # Only a card payment on the golfer's own record can be refunded from this page.
              "card_refundable" => g.can_refund?,
              "add_ons" => g.add_ons_breakdown(include_prices: can_view_finances)
            )
            if can_view_finances
              row["add_ons_total_cents"] = g.add_ons_total_cents
              row["booked_amount_cents"] = g.booked_amount_cents
              row["amount_to_confirm_cents"] = g.payment_amount_cents if g.filled_in_amount?
            end
            # Whoever takes the money at the door has to know how much. See EntryAmounts.
            # The key is always there: a page that doesn't find it is talking to an older API and asks for the amount.
            # Nil on an unpaid entry: what it owes isn't known, so staff have to check it and type it.
            row["amount_due_cents"] = EntryAmounts.visible({ payment_status: g.payment_status, amount_due_cents: g.amount_due_cents }, amounts_view)[:amount_due_cents]
            row["can_send_payment_link"] = g.can_send_payment_link?
            row
          },
          teams: teams.map { |team|
            row = team.as_json(only: [:id, :contact_name, :contact_email, :contact_phone, :company, :registration_status, :payment_status,
                                      :payment_method, :payment_type, :paid_at, :payment_verified_by_name, :receipt_number, :payment_notes, :created_at, :updated_at])
                      .merge("name" => team.display_team_name, "players" => team.team_members.map(&:name), "card_charged" => team.card_payment_on_record?,
                             "amount_due_cents" => team.amount_due_cents, "payment_amount_cents" => team.payment_amount_cents,
                             "refund_amount_cents" => team.refund_amount_cents,
                             "booked_amount_cents" => team.booked_amount_cents)
            # The key for what it owes is always there. See the golfers above.
            { "amount_due_cents" => nil }.merge(EntryAmounts.visible(row.symbolize_keys, amounts_view).stringify_keys)
          },
          stats: stats
        }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Tournament not found' }, status: :not_found
      end

      # POST /api/v1/admin/organizations/:slug/tournaments
      # Create a new tournament for the organization
      def create_tournament
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        attrs = tournament_params.to_h
        tentative = Tournament.tentative_flags(attrs)
        attrs = attrs.except(*tentative.keys)
        attrs['config'] = (attrs['config'] || {}).merge(tentative) if tentative.any?
        if attrs.key?('course_configs')
          courses = Array(attrs.delete('course_configs')).map(&:to_h)
          attrs['config'] = (attrs['config'] || {}).merge('course_configs' => courses)
          attrs['total_holes'] = courses.sum { |course| course['hole_count'].to_i }
        end
        if attrs.key?('teams_per_start_position')
          attrs['config'] = (attrs['config'] || {}).merge(
            'teams_per_start_position' => attrs.delete('teams_per_start_position').to_i
          )
        end
        if attrs.key?('start_positions_per_hole')
          value = attrs.delete('start_positions_per_hole')
          attrs['config'] = (attrs['config'] || {}).merge(
            'start_positions_per_hole' => value.present? ? value.to_i : nil
          ).compact
        end

        if attrs.key?('team_categories')
          attrs['config'] = (attrs['config'] || {}).merge(
            'team_categories' => Array(attrs.delete('team_categories')).map { |c| c.to_s.strip }.reject(&:blank?).uniq
          )
        end

        tournament = organization.tournaments.build(attrs)
        
        # Generate slug if not provided
        if tournament.slug.blank?
          base_slug = "#{tournament.name.parameterize}-#{tournament.year}"
          tournament.slug = base_slug
          
          # Ensure uniqueness
          counter = 1
          while organization.tournaments.exists?(slug: tournament.slug)
            tournament.slug = "#{base_slug}-#{counter}"
            counter += 1
          end
        end

        if tournament.save
          render json: {
            tournament: tournament.as_json(
              only: [:id, :name, :slug, :year, :edition, :status, :event_date,
                     :location_name, :entry_fee, :max_capacity, :event_type,
                     :team_size, :capacity_unit, :allow_partial_teams,
                     :theme_preset, :use_org_branding],
              methods: %i[tentative_date tentative_price]
            ),
            message: 'Tournament created successfully'
          }, status: :created
        else
          render json: { error: tournament.errors.full_messages.join(', ') }, status: :unprocessable_entity
        end
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Organization not found' }, status: :not_found
      end

      # POST /api/v1/admin/organizations/:slug/tournaments/:tournament_slug/golfers
      # Admin endpoint - create a golfer (manual registration)
      def create_golfer
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        tournament = organization.tournaments.find_by!(slug: params[:tournament_slug])
        # The walk-in window asks for the category. One opened before it did can only be refreshed.
        raise PaidAmount::PageOutdated if golfer_params[:payment_type] == 'walk_in' && golfer_params[:team_category].blank?

        typed_cents = typed_amount_cents
        golfer = nil
        # The event's price can't change between comparing it with the one on screen and saving.
        saved = tournament.with_lock do
          golfer = tournament.golfers.build(golfer_params)
          golfer.payment_amount_cents = tournament.walk_in_price_cents if golfer.payment_type == 'walk_in'
          golfer.record_accepted_amount(typed_cents, shown_amount_cents)
          if golfer.payment_status == 'paid'
            golfer.assign_attributes(paid_at: Time.current, payment_verified_at: Time.current, payment_verified_by_id: current_admin&.id,
                                     payment_verified_by_name: current_admin&.name || current_admin&.email,
                                     payment_notes: params[:payment_notes].presence)
          end
          golfer.save
        end

        if saved
          finish_paid_entry(golfer)
          render json: {
            golfer: golfer.as_json(
              only: [:id, :name, :email, :phone, :company, :registration_status,
                     :payment_status, :payment_method, :notes, :created_at]
            ),
            message: 'Golfer added successfully'
          }, status: :created
        else
          render json: { error: golfer.errors.full_messages.join(', ') }, status: :unprocessable_entity
        end
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Tournament not found' }, status: :not_found
      end

      # PATCH /api/v1/admin/organizations/:slug/tournaments/:tournament_slug/golfers/:golfer_id
      # Admin endpoint - update a golfer
      def update_golfer
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        tournament = organization.tournaments.find_by!(slug: params[:tournament_slug])
        golfer = tournament.golfers.find(params[:golfer_id])

        # Read it again under the lock, so an amount someone just recorded isn't replaced.
        saved = golfer.with_entry_lock do
          golfer.assign_attributes(golfer_params)
          golfer.check_payment_edit!(params[:seen_updated_at])
          golfer.save
        end
        if saved
          owes_again = owes_again_message(golfer)
          if owes_again
            ActivityLog.log(admin: current_admin, action: 'payment_updated', target: golfer, details: owes_again,
                            metadata: { previous_status: 'paid', new_status: 'unpaid', payment_amount_cents: golfer.payment_amount_cents })
          end
          render json: {
            golfer: golfer_response(golfer),
            message: 'Golfer updated successfully',
            owes_again: owes_again
          }.compact
        else
          render json: { error: golfer.errors.full_messages.join(', ') }, status: :unprocessable_entity
        end
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Golfer not found' }, status: :not_found
      end

      # POST /api/v1/admin/organizations/:slug/tournaments/:tournament_slug/golfers/:golfer_id/cancel
      # Admin endpoint - cancel a golfer's registration
      def cancel_golfer
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        tournament = organization.tournaments.find_by!(slug: params[:tournament_slug])
        golfer = tournament.golfers.find(params[:golfer_id])
        reason = params[:reason]

        if golfer.registration_status == 'cancelled'
          render json: { error: 'Registration already cancelled' }, status: :unprocessable_entity
          return
        end

        old_group = golfer.group

        golfer.with_entry_lock do
          # A page from before this release doesn't say which version it showed.
          golfer.check_page!(params[:seen_updated_at]) if params.key?(:seen_updated_at)
          golfer.clear_group_assignment! if old_group.present?
          golfer.cancel!(admin: current_admin, reason: reason)
        end

        if old_group.present?
          begin
            ActivityLog.log(
              admin: current_admin,
              action: 'golfer_removed_from_group',
              target: golfer,
              details: "Removed #{golfer.name} from #{old_group.hole_position_label} (cancelled)"
            )
          rescue StandardError => e
            Rails.logger.error("Failed to log group removal: #{e.message}")
          end
        end

        begin
          ActivityLog.log(
            admin: current_admin,
            action: 'golfer_cancelled',
            target: golfer,
            details: "Cancelled registration for #{golfer.name}",
            metadata: { reason: reason }
          )
        rescue StandardError => e
          Rails.logger.error("Failed to log cancellation activity: #{e.message}")
        end

        begin
          GolferMailer.cancellation_email(golfer, cancelled_at: Time.current).deliver_later
        rescue StandardError => e
          Rails.logger.error("Failed to send cancellation email: #{e.message}")
        end

        broadcast_golfer_update(golfer)

        render json: {
          golfer: golfer_response(golfer),
          message: 'Registration cancelled successfully'
        }
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Golfer not found' }, status: :not_found
      end

      # POST /api/v1/admin/organizations/:slug/tournaments/:tournament_slug/golfers/:golfer_id/refund
      # Admin endpoint - process refund (Stripe for online payments, manual for cash/check)
      def refund_golfer
        organization = Organization.find_by_slug!(params[:slug])
        require_org_admin!(organization)
        return if performed?

        tournament = organization.tournaments.find_by!(slug: params[:tournament_slug])
        golfer = tournament.golfers.find(params[:golfer_id])

        reason = params[:reason]

        # The page may show another payment than the one on record now, or not say what it shows. Then nothing is asked of Stripe.
        golfer.with_entry_lock { golfer.check_page!(params[:seen_updated_at]) }

        # A golfer who signed up to pay by card can still have paid by hand. That refund is given by hand too.
        if golfer.payment_type == 'stripe' && golfer.card_charged?
          if golfer.refunded?
            render json: { error: 'Already refunded' }, status: :unprocessable_entity
            return
          end

          if golfer.payment_status != 'paid'
            render json: { error: 'Cannot refund unpaid registration' }, status: :unprocessable_entity
            return
          end

          unless golfer.can_refund?
            render json: { error: 'Cannot process Stripe refund for this golfer' }, status: :unprocessable_entity
            return
          end

          old_group = golfer.group

          # Process refund first; only detach group after successful refund (golfer_refunded is logged once by StripeReconciler)
          stripe_refund = golfer.process_refund!(
            admin: current_admin,
            reason: reason,
            clear_group_assignment: old_group.present?
          )

          begin
            GolfersChannel.announce(golfer.tournament_id,
              action: 'updated',
              golfer: GolferSerializer.new(golfer, amounts: :all).as_json)
          rescue StandardError => e
            Rails.logger.error("Failed to broadcast golfer update: #{e.message}")
          end

          render json: {
            golfer: golfer_response(golfer),
            refund: {
              id: stripe_refund.id,
              amount: stripe_refund.amount,
              status: stripe_refund.status
            },
            message: 'Refund recorded successfully'
          }
        else
          response_payload = nil
          given_now = nil

          golfer.with_entry_lock do
            golfer.check_manual_refund!(params[:seen_updated_at])
            refund_amount = golfer.manual_refund_total!(params[:refund_amount_cents])
            given_before = golfer.given_back_cents

            old_group = golfer.group
            golfer.clear_group_assignment! if old_group.present?

            golfer.update!(
              registration_status: 'cancelled',
              payment_status: 'refunded',
              refund_amount_cents: refund_amount,
              **golfer.refund_details(current_admin, reason)
            )
            given_now = golfer.refund_amount_cents - given_before

            response_payload = {
              golfer: golfer_response(golfer),
              message: 'Refund recorded successfully'
            }
          end

          begin
            GolferMailer.refund_confirmation_email(golfer, amount_cents: given_now, refunded_at: Time.current).deliver_later
          rescue StandardError => e
            Rails.logger.error("Failed to send refund email: #{e.message}")
          end

          begin
            ActivityLog.log(
              admin: current_admin,
              action: 'golfer_refunded',
              target: golfer,
              details: "Marked #{golfer.name} as refunded (manual) - $#{'%.2f' % (given_now / 100.0)} (total refunded: $#{'%.2f' % (golfer.refund_amount_cents / 100.0)})",
              metadata: { reason: reason, amount_cents: given_now, cumulative_refund_cents: golfer.refund_amount_cents }
            )
          rescue StandardError => e
            Rails.logger.error("Failed to log manual refund activity: #{e.message}")
          end

          begin
            GolfersChannel.announce(golfer.tournament_id,
              action: 'updated',
              golfer: GolferSerializer.new(golfer, amounts: :all).as_json)
          rescue StandardError => e
            Rails.logger.error("Failed to broadcast golfer update: #{e.message}")
          end

          render json: response_payload
        end
      rescue Stripe::StripeError => e
        Rails.logger.error("Stripe refund error: #{e.message}")
        render json: { error: "Stripe refund failed: #{e.message}" }, status: :unprocessable_entity
      rescue RuntimeError => e
        Rails.logger.error("Refund runtime error: #{e.message}")
        render json: { error: e.message }, status: :unprocessable_entity
      rescue ActiveRecord::RecordNotFound
        render json: { error: 'Golfer not found' }, status: :not_found
      rescue ActiveRecord::RecordInvalid => e
        Rails.logger.error("Refund database error: #{e.message}")
        render json: { error: "Failed to update golfer record: #{e.message}" }, status: :unprocessable_entity
      end

      # GET /api/v1/admin/organizations/:slug/members
      def members
        org = Organization.find_by!(slug: params[:slug])
        require_org_admin!(org)
        return if performed?

        memberships = org.organization_memberships.includes(:user).order(created_at: :asc)
        tournaments = org.tournaments.order(event_date: :desc, id: :desc).pluck(:id, :name, :slug).map do |id, name, slug|
          { id: id, name: name, slug: slug }
        end

        render json: {
          members: memberships.map { |m| member_response(m) },
          role_catalog: OrganizationMembership.role_catalog,
          capability_catalog: OrganizationMembership::CAPABILITY_CATALOG,
          tournaments: tournaments
        }
      end

      # POST /api/v1/admin/organizations/:slug/members
      def add_member
        org = Organization.find_by!(slug: params[:slug])
        require_org_admin!(org)
        return if performed?

        email = params[:email]&.strip&.downcase

        unless email.present? && email.match?(URI::MailTo::EMAIL_REGEXP)
          return render json: { error: "A valid email address is required" }, status: :unprocessable_entity
        end

        user = User.where('LOWER(email) = LOWER(?)', email).first

        unless user
          user = User.create!(
            email: email,
            clerk_id: "pending_#{Digest::SHA256.hexdigest(email)[0..23]}",
            role: 'org_admin'
          )
        end

        existing = org.organization_memberships.find_by(user: user)
        if existing
          return render json: { error: "This user is already a member of this organization." }, status: :unprocessable_entity
        end

        role = params[:role].presence || 'org_admin'
        unless OrganizationMembership::ROLES.include?(role)
          return render json: { error: "Invalid role: #{role}" }, status: :unprocessable_entity
        end

        permissions_override = normalize_member_permissions(params[:permissions])
        if permissions_override == :invalid
          return render json: { error: "permissions must be a JSON object of capability booleans" }, status: :unprocessable_entity
        end

        scoped_ids = params.key?(:scoped_tournament_ids) ? parse_scoped_tournament_ids(params[:scoped_tournament_ids]) : []
        if scoped_ids == :invalid
          return render json: { error: "scoped_tournament_ids must be an array of positive tournament IDs" }, status: :unprocessable_entity
        end

        membership = org.organization_memberships.create!(
          user: user,
          role: role,
          permissions: permissions_override,
          scoped_tournament_ids: scoped_ids
        )

        ActivityLog.log(
          admin: current_user,
          action: "admin_created",
          target: user,
          organization: org,
          details: "Invited #{user.email} as #{membership.role_label}",
          metadata: { role: membership.role, permissions: membership.permissions, scoped_tournament_ids: membership.scoped_tournament_ids }
        )

        SendUserInviteEmailJob.perform_later(user.id, current_user&.id, role, org.id)

        render json: {
          member: member_response(membership),
          invitation_sent: true
        }, status: :created
      rescue ActiveRecord::RecordInvalid => e
        render json: { error: e.record.errors.full_messages.join(', ') }, status: :unprocessable_entity
      end

      # POST /api/v1/admin/organizations/:slug/members/:member_id/resend_invite
      def resend_invite
        org = Organization.find_by!(slug: params[:slug])
        require_org_admin!(org)
        return if performed?

        membership = org.organization_memberships.find(params[:member_id])
        user = membership.user

        unless user.clerk_id&.start_with?('pending_')
          return render json: { error: "This user has already accepted their invitation." }, status: :unprocessable_entity
        end

        SendUserInviteEmailJob.perform_later(user.id, current_user&.id, membership.role, org.id)

        render json: { message: "Invitation email queued for #{user.email}" }
      end

      # PATCH /api/v1/admin/organizations/:slug/members/:member_id
      def update_member
        org = Organization.find_by!(slug: params[:slug])
        require_org_admin!(org)
        return if performed?

        membership = org.organization_memberships.find(params[:member_id])
        if membership.user_id == current_user.id && !current_user.super_admin?
          return render json: { error: "Forbidden: Cannot modify your own role or permissions" }, status: :forbidden
        end

        updates = {}

        if params.key?(:role)
          new_role = params[:role].to_s
          unless OrganizationMembership::ROLES.include?(new_role)
            return render json: { error: "Invalid role" }, status: :unprocessable_entity
          end
          if membership.admin? && !OrganizationMembership::ADMIN_ROLES.include?(new_role) && org.organization_memberships.admins.count <= 1
            return render json: { error: "Cannot demote the last admin" }, status: :unprocessable_entity
          end
          updates[:role] = new_role
        end

        if params.key?(:permissions)
          perms = normalize_member_permissions(params[:permissions])
          if perms == :invalid
            return render json: { error: "permissions must be a JSON object of capability booleans" }, status: :unprocessable_entity
          end
          updates[:permissions] = perms
        end

        if params.key?(:scoped_tournament_ids)
          parsed_ids = parse_scoped_tournament_ids(params[:scoped_tournament_ids])
          if parsed_ids == :invalid
            return render json: { error: "scoped_tournament_ids must be an array of positive tournament IDs" }, status: :unprocessable_entity
          end
          updates[:scoped_tournament_ids] = parsed_ids
        end

        before_state = { role: membership.role, permissions: membership.permissions, scoped_tournament_ids: membership.scoped_tournament_ids }
        membership.update!(updates)

        ActivityLog.log(
          admin: current_user,
          action: "member_permissions_updated",
          target: membership.user,
          organization: org,
          details: "Updated permissions for #{membership.user.email} (#{membership.role_label})",
          metadata: { before: before_state, after: { role: membership.role, permissions: membership.permissions, scoped_tournament_ids: membership.scoped_tournament_ids } }
        )

        render json: { member: member_response(membership) }
      rescue ActiveRecord::RecordInvalid => e
        render json: { error: e.record.errors.full_messages.join(', ') }, status: :unprocessable_entity
      end

      # DELETE /api/v1/admin/organizations/:slug/members/:member_id
      def remove_member
        org = Organization.find_by!(slug: params[:slug])
        require_org_admin!(org)
        return if performed?

        membership = org.organization_memberships.find(params[:member_id])

        if membership.user_id == current_user.id && !current_user.super_admin?
          return render json: { error: "Forbidden: Cannot remove yourself" }, status: :forbidden
        end

        # Don't let the last admin remove themselves
        if membership.admin? && org.organization_memberships.admins.count <= 1
          return render json: { error: "Cannot remove the last admin" }, status: :unprocessable_entity
        end

        removed_email = membership.user.email
        membership.destroy!

        ActivityLog.log(
          admin: current_user,
          action: "admin_deleted",
          target: nil,
          organization: org,
          details: "Removed #{removed_email} from #{org.name}",
          metadata: { removed_email: removed_email }
        )

        render json: { success: true }
      end

      private

      # Compute hole position labels for all golfers in one query instead of 2 per golfer
      def bulk_hole_position_labels(tournament_id, golfers)
        groups_by_id = {}
        golfers.each do |g|
          groups_by_id[g.group_id] = g.group if g.group
        end
        return {} if groups_by_id.empty?

        tournament = Tournament.find(tournament_id)

        groups_by_hole = Group.where(tournament_id: tournament_id)
                              .where.not(hole_number: nil)
                              .order(:group_number)
                              .group_by { |group| [group.starting_course_key, group.hole_number] }

        golfers.each_with_object({}) do |g, labels|
          grp = groups_by_id[g.group_id]
          next labels[g.id] = nil unless grp
          next labels[g.id] = "Unassigned" unless grp.assigned_start?

          hole_groups = groups_by_hole[[grp.starting_course_key, grp.hole_number]] || []
          idx = hole_groups.index { |hg| hg.id == grp.id }
          letter = idx ? ('A'..'Z').to_a[idx] || 'X' : 'X'
          prefix = tournament.starting_position_prefix(grp.starting_course_key)
          labels[g.id] = [prefix, "#{grp.hole_number}#{letter}"].compact.join(' ')
        end
      end

      def parse_scoped_tournament_ids(raw)
        return :invalid unless raw.is_a?(Array)

        parsed = []
        raw.each do |entry|
          if entry.is_a?(Integer) && entry.positive?
            parsed << entry
          elsif entry.is_a?(String) && entry.strip.match?(/\A[1-9]\d*\z/)
            parsed << entry.strip.to_i
          else
            return :invalid
          end
        end
        parsed.uniq
      end

      def normalize_member_permissions(raw)
        return {} if raw.nil?

        hash = raw.respond_to?(:to_unsafe_h) ? raw.to_unsafe_h : raw
        return :invalid unless hash.is_a?(Hash)

        hash.each_with_object({}) do |(k, v), acc|
          next if v.nil? || v == ""
          acc[k.to_s] = case v
                        when true, "true" then true
                        when false, "false" then false
                        else v
                        end
        end
      end

      def member_response(membership)
        user = membership.user
        {
          id: membership.id,
          user_id: user.id,
          name: user.name || user.email,
          email: user.email,
          role: membership.role,
          canonical_role: membership.canonical_role,
          role_label: membership.role_label,
          permissions: membership.permissions || {},
          effective_capabilities: membership.effective_capabilities,
          scoped_tournament_ids: membership.scoped_tournament_ids || [],
          invitation_pending: user.clerk_id&.start_with?('pending_') || false,
          created_at: membership.created_at
        }
      end

      # An entry added as already paid gets the same record and tickets as one marked paid later.
      def finish_paid_entry(golfer)
        return unless golfer.payment_status == 'paid'

        ActivityLog.log(
          admin: current_admin, action: 'payment_marked', target: golfer,
          details: "Added #{golfer.name} as paid (#{golfer.payment_method.presence || 'no method given'})",
          metadata: { payment_method: golfer.payment_method, payment_amount_cents: golfer.payment_amount_cents }
        )
        golfer.create_raffle_tickets!
        golfer.create_purchased_raffle_tickets!
      rescue StandardError => e
        Rails.logger.warn("Failed to finish a new paid entry: #{e.message}")
      end

      def golfer_response(golfer)
        golfer.as_json(
          only: [:id, :name, :email, :phone, :company, :registration_status,
                 :payment_status, :payment_method, :payment_type, :notes, 
                 :checked_in_at, :created_at, :updated_at]
        ).merge("can_send_payment_link" => golfer.can_send_payment_link?)
      end

      def broadcast_golfer_update(golfer)
        GolfersChannel.announce(golfer.tournament_id,
          action: 'updated',
          golfer: GolferSerializer.new(golfer, amounts: :all).as_json)
      rescue StandardError => e
        Rails.logger.error("Failed to broadcast golfer update: #{e.message}")
      end

      def golfer_params
        params.require(:golfer).permit(
          :name, :email, :phone, :mobile, :company, :address,
          :payment_type, :payment_status, :payment_method,
          :registration_status, :registration_source, :notes, :waiver_accepted_at,
          :is_team_captain,
          :partner_name, :partner_email, :partner_phone, :team_category
        )
      end

      def tournament_params
        raw = params.require(:tournament)
        attributes = raw.except(:story_photos, :homepage_config).permit(
          :name, :year, :edition, :event_type, :status, :slug,
          :event_date, :registration_time, :start_time, :check_in_time,
          :location_name, :location_address,
          :tournament_format, :scoring_type, :team_size, :capacity_unit, :allow_partial_teams, :teams_per_start_position, :start_positions_per_hole, :shotgun_start,
          :max_capacity, :reserved_slots, :waitlist_enabled, :waitlist_max,
          :entry_fee, :early_bird_fee, :early_bird_deadline,
          :allow_cash, :allow_check, :allow_card, :checks_payable_to, :payment_instructions,
          :registration_opens_at, :registration_deadline, :tentative_date, :tentative_price,
          :contact_name, :contact_phone, :fee_includes, :tournament_info,
          :walkin_fee, :walkin_registration_open,
          :banner_url_override, :logo_url_override, :signature_image_url_override,
          :theme_preset, :use_org_branding,
          :commemorative_banner_url, :tribute_title, :tribute_subtitle,
          :waiver_enabled, :waiver_text, :show_public_sponsors, :sponsor_wall_title,
          :directory_listed,
          team_categories: [],
          course_configs: [:key, :name, :hole_count]
        )
        # Keep the JSON shape intact so the model can reject malformed entries.
        attributes[:story_photos] = raw[:story_photos].as_json if raw.key?(:story_photos)
        attributes[:homepage_config] = raw[:homepage_config].as_json if raw.key?(:homepage_config)
        attributes
      end

      def organization_params
        raw = params.require(:organization)
        attributes = raw.except(:homepage_config).permit(
          :name, :slug, :description, :logo_url, :reversed_logo_url, :primary_color,
          :show_homepage_sponsors,
          :banner_url, :contact_email, :contact_phone, :website_url,
          :sms_sender_id,
          :offseason_enabled, :offseason_title, :offseason_message,
          :offseason_cta_label, :offseason_cta_url,
          settings: {}
        )
        attributes[:homepage_config] = raw[:homepage_config].as_json if raw.key?(:homepage_config)
        attributes
      end

      def domain_params
        params.require(:domain).permit(:hostname, :is_primary, :verified_at)
      end

      def domain_response(domain)
        {
          id: domain.id,
          hostname: domain.hostname,
          is_primary: domain.is_primary,
          verified_at: domain.verified_at,
          created_at: domain.created_at,
          updated_at: domain.updated_at
        }
      end

      def organization_response(org)
        domains = org.organization_domains.primary_first
        {
          id: org.id,
          name: org.name,
          slug: org.slug,
          description: org.description,
          logo_url: org.logo_url,
          reversed_logo_url: org.reversed_logo_url,
          show_homepage_sponsors: org.show_homepage_sponsors,
          primary_color: org.primary_color,
          banner_url: org.banner_url,
          contact_email: org.contact_email,
          contact_phone: org.contact_phone,
          website_url: org.website_url,
          sms_sender_id: org.sms_sender_id,
          primary_host: domains.first&.hostname,
          domains: domains.map { |d| domain_response(d) },
          offseason_enabled: org.offseason_enabled,
          offseason_title: org.offseason_title,
          offseason_message: org.offseason_message,
          offseason_cta_label: org.offseason_cta_label,
          offseason_cta_url: org.offseason_cta_url,
          settings: org.settings || {},
          homepage_config: org.homepage_config || {},
          features: Features.for(org).to_h,
          feature_overrides: Features.for(org).organization_overrides,
          subscription_status: org.subscription_status,
          tournament_count: org.tournament_count,
          admin_count: org.admin_count,
          created_at: org.created_at,
          updated_at: org.updated_at
        }
      end

      def normalize_feature_input(raw)
        return nil if raw.nil?
        return :invalid unless raw.is_a?(ActionController::Parameters) || raw.is_a?(Hash)

        raw.keys.each_with_object({}) do |key, acc|
          val = raw[key]
          acc[key.to_s] = case val
                          when true, "true" then true
                          when false, "false" then false
                          when nil, "" then nil
                          else val
                          end
        end
      end

      def features_response(organization)
        org_features = Features.for(organization)
        tournaments = organization.tournaments.order(year: :desc, created_at: :desc)

        {
          catalog: GolfFeaturesCatalog.as_json,
          organization: {
            id: organization.id,
            name: organization.name,
            slug: organization.slug,
            offseason_enabled: organization.offseason_enabled,
            features: org_features.to_h,
            feature_overrides: org_features.organization_overrides
          },
          tournaments: tournaments.map do |tournament|
            t_features = Features.for(organization, tournament)
            {
              id: tournament.id,
              name: tournament.name,
              slug: tournament.slug,
              year: tournament.year,
              status: tournament.status,
              raffle_enabled: tournament.raffle_enabled,
              features: t_features.to_h,
              feature_overrides: t_features.tournament_overrides
            }
          end
        }
      end
    end
  end
end
