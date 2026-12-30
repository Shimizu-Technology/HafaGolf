# frozen_string_literal: true

class ApplicationController < ActionController::API
  before_action :resolve_current_tenant

  private

  # Populates Current.tenant_host and Current.organization from host headers.
  # Treated strictly as a routing hint; controllers enforce auth and ownership separately.
  def resolve_current_tenant
    Current.tenant_host = TenantResolver.extract_host(request)
    Current.organization = TenantResolver.resolve_host(Current.tenant_host)
  end

  # Sets transaction-scoped PostgreSQL RLS session variables (`SET LOCAL`) strictly
  # AFTER authentication has run. Never trusts raw `Authorization` headers or missing hosts.
  # - Verified super_admin -> platform access (`app.rls_bypass = 'on'`)
  # - Verified org admin / volunteer / tournament admin -> org UUID allowlist (`app.accessible_organization_ids`)
  # - Verified golfer / sponsor token -> single org (`app.current_organization_id`)
  # - Public request on resolved tenant host -> single org (`app.current_organization_id`)
  # - Unauthenticated hostless request (including spoofed Bearer headers) -> fail-closed (0 rows)
  def with_tenant_rls_context(&block)
    if respond_to?(:current_user, true) && current_user.present?
      with_user_rls_context(&block)
    elsif instance_variable_defined?(:@current_golfer) && @current_golfer.present?
      TenantContext.with_organization(@current_golfer.tournament.organization_id, &block)
    elsif instance_variable_defined?(:@sponsor) && @sponsor.present?
      TenantContext.with_organization(@sponsor.tournament.organization_id, &block)
    elsif Current.organization.present?
      TenantContext.with_organization(Current.organization, &block)
    else
      TenantContext.with_closed_access(&block)
    end
  end

  def with_user_rls_context(&block)
    if current_user&.super_admin?
      TenantContext.with_platform_access(&block)
    elsif current_user.present?
      TenantContext.with_organizations(current_user.accessible_organization_ids, &block)
    else
      TenantContext.with_closed_access(&block)
    end
  end

  # Verifies that a record's organization matches the resolved tenant host when present.
  # Returns true when valid, or renders 404/401 and returns false on cross-tenant mismatch.
  def verify_tenant_match!(organization_id, status: :not_found, message: "Resource not found")
    return true unless Current.organization.present?
    return true if organization_id.to_s == Current.organization.id.to_s

    render json: { error: message }, status: status
    false
  end

  # Finds a golfer or team registration by its own payment token. Tokens are random, so this may look
  # across organizations; callers check the tenant next. A linked pair has one token, and the golfer comes first.
  def find_by_payment_token(token)
    token = token.to_s.strip
    return if token.blank?

    TenantContext.with_platform_access do
      Golfer.includes(tournament: :organization).find_by(payment_token: token) ||
        Registration.includes(:team_members, tournament: :organization).find_by(payment_token: token)
    end
  end

  # One set of answers for every way to start a payment.
  PAYMENT_ANSWERS = {
    paid: [:unprocessable_entity, "already_paid", "Registration has already been paid"],
    refunded: [:unprocessable_entity, "payment_closed", "This entry's payment was refunded or is disputed. Please ask the organizer."],
    not_payable: [:unprocessable_entity, "not_payable", "Cancelled or waitlisted registrations cannot be paid online."],
    online_off: [:unprocessable_entity, "online_off", "Online card checkout is not enabled for this organization."],
    outside_off: [:unprocessable_entity, "outside_off", "External checkout URL is not configured for this event."],
    not_configured: [:service_unavailable, "not_configured", "Card payment isn't set up yet. Please ask the organizer."],
    amount_unknown: [:conflict, "amount_to_check", "The organizer has to confirm the amount for this entry before it can be paid online. Nothing was charged."],
    amount_changed: [:conflict, "total_changed", "The amount for this entry has changed. Nothing was charged."],
    checking: [:conflict, "payment_checking", "An earlier payment for this entry was started, and we can't tell yet if it went through. We haven't opened another one. Please ask the organizer before you pay again."],
    processing: [:conflict, "payment_checking", "Your earlier payment is still being processed. Please don't pay again."],
    retry: [:service_unavailable, "payment_retry", "We couldn't open the payment page. Nothing was charged. Please try again in a moment."],
    rejected: [:unprocessable_entity, "payment_rejected", "The payment page couldn't be opened. Nothing was charged. Please ask the organizer."]
  }.freeze

  def render_payment_answer(answer, record)
    who = { (record.is_a?(Registration) ? :registration_id : :golfer_id) => record.id }
    case answer.code
    when :checkout
      attempt = answer.attempt
      if attempt.nil? || attempt.external?
        render json: { redirect_url: answer.url, amount_due_cents: answer.amount_due_cents, **who }
      else
        render json: { checkout_url: answer.url, session_id: attempt.checkout_session_id, test_mode: attempt.simulated?, **who }
      end
    when :settled
      render json: { settled: true, message: "There is nothing to pay. This entry is confirmed.", **who }
    else
      status, code, message = PAYMENT_ANSWERS.fetch(answer.code)
      body = { error: message, code: code }
      body[:amount_due_cents] = answer.amount_due_cents if answer.code == :amount_changed
      render json: body, status: status
    end
  end

  # Resolves an organization for public endpoints from Current.organization or an explicit slug.
  def resolve_public_organization
    return Current.organization if Current.organization.present?
    return Organization.find_by(slug: params[:organization_slug].to_s.downcase) if params[:organization_slug].present?

    nil
  end

  # Resolves a public tournament scoped to Current.organization when resolved.
  # Never falls back to a global tournament across other organizations.
  def resolve_public_tournament(tournament_id: params[:tournament_id], require_listed: false)
    scope = Current.organization.present? ? Current.organization.tournaments : Tournament.all
    scope = scope.where(public_listed: true) if require_listed

    if tournament_id.present?
      scope.find_by(id: tournament_id)
    else
      org = resolve_public_organization
      return nil unless org

      candidate = Tournament.current_for(org)
      return nil if require_listed && candidate && !candidate.public_listed?

      candidate
    end
  end
end
