# frozen_string_literal: true

namespace :qa_agents do
  desc "Verify rehearsal account scope on a local synthetic database"
  task verify: :environment do
    expected_database = ENV["EXPECTED_DB_NAME"].to_s.strip
    local_hosts = %w[127.0.0.1 ::1]
    config = ActiveRecord::Base.connection_db_config.configuration_hash
    if !Rails.env.development? || expected_database.blank? || config[:database] != expected_database ||
       !local_hosts.include?(config[:host])
      abort "QA_AGENTS_OK=no: expected the dedicated local development database"
    end

    connection = ActiveRecord::Base.connection
    unless connection.current_database == expected_database && local_hosts.include?(connection.select_value("SELECT host(inet_server_addr())"))
      abort "QA_AGENTS_OK=no: connected to an unexpected database or server"
    end

    email_prefix = ENV["QA_EMAIL_PREFIX"].to_s.strip.downcase
    if email_prefix.length < 8 || !email_prefix.include?("+") || email_prefix.include?("@")
      abort "QA_AGENTS_OK=no: set the private literal email prefix"
    end

    ActiveRecord::Base.logger.silence do
      TenantContext.with_platform_access do
        organization = Organization.find_by(slug: ENV["QA_ORG_SLUG"].presence)
        tournament = organization&.tournaments&.find_by(slug: ENV["QA_TOURNAMENT_SLUG"].presence)
        abort "QA_AGENTS_OK=no: expected a marked demo organization and rehearsal tournament" unless
          tournament && organization.settings["qa_demo"] == true

        escaped_prefix = ActiveRecord::Base.sanitize_sql_like(email_prefix)
        users = User.where("LOWER(email) LIKE ?", "#{escaped_prefix}%").includes(:organization_memberships, :tournament_assignments).to_a
        abort "QA_AGENTS_OK=no: no accounts match the configured prefix" if users.empty?

        allowed_roles = %w[coordinator raffle_volunteer checkin_volunteer]
        disallowed_capabilities = %w[manage_finances manage_settings manage_team send_broadcasts]
        invalid_count = users.count do |user|
          memberships = user.organization_memberships
          membership = memberships.first
          user.role != "tournament_admin" ||
            !user.clerk_id.to_s.start_with?("user_") ||
            user.tournament_assignments.any? ||
            memberships.size != 1 ||
            membership.organization_id != organization.id ||
            !allowed_roles.include?(membership.role) ||
            membership.scoped_tournament_ids != [ tournament.id ] ||
            disallowed_capabilities.any? { |capability| membership.effective_capabilities.fetch(capability) }
        end
        abort "QA_AGENTS_OK=no: #{invalid_count} of #{users.size} accounts failed the scope check" if invalid_count.positive?

        puts "QA_AGENTS_OK=yes: #{users.size} accounts scoped to one rehearsal tournament"
      end
    end
  end
end
