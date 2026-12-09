# frozen_string_literal: true

class OrganizationDomain < ApplicationRecord
  HOSTNAME_FORMAT = /\A[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\z/

  belongs_to :organization

  before_validation :normalize_hostname
  before_save :clear_other_primaries, if: -> { is_primary? && (new_record? || will_save_change_to_is_primary?) }
  after_commit :invalidate_cors_cache

  validates :hostname, presence: true,
                       length: { maximum: 253 },
                       format: { with: HOSTNAME_FORMAT, message: "must be a valid hostname (no scheme, path, or port)" },
                       uniqueness: { case_sensitive: false }

  scope :verified, -> { where.not(verified_at: nil) }
  scope :primary_first, -> { order(is_primary: :desc, created_at: :asc) }

  def self.normalize_host(raw)
    return nil if raw.blank?

    value = raw.to_s.strip.downcase
    # Strip scheme if a full URL or Origin header was passed
    if value.include?("://")
      value = URI.parse(value).host.to_s.downcase
    else
      value = value.split("/").first.to_s
      value = value.split(":").first.to_s
    end
    value = value.sub(/\.\z/, "")
    value.presence
  rescue URI::InvalidURIError
    nil
  end

  def verified?
    verified_at.present?
  end

  def platform_managed_host?
    host = hostname.to_s.downcase
    return false if host.blank?
    return true if OrgUrlBuilder::LOCAL_HOSTS.include?(host) || (Rails.env.local? && host.end_with?(".localhost"))

    platform_host = URI.parse(OrgUrlBuilder.admin_base_url).host.to_s.downcase
    return false if platform_host.blank?
    return true if host == platform_host

    parts = platform_host.split(".")
    if parts.length >= 3
      base_domain = parts[1..].join(".")
      return true if host.end_with?(".#{base_domain}")
    end

    false
  rescue URI::InvalidURIError
    false
  end

  # Public directory links should only point to domains that actually route to HafaGolf
  # (verified custom domains or platform-managed subdomains), never unmigrated external domains.
  def public_links_live?
    verified? || platform_managed_host?
  end

  private

  def normalize_hostname
    self.hostname = self.class.normalize_host(hostname)
  end

  def clear_other_primaries
    return unless organization_id.present?

    scope = OrganizationDomain.where(organization_id: organization_id, is_primary: true)
    scope = scope.where.not(id: id) if persisted?
    scope.update_all(is_primary: false)
  end

  def invalidate_cors_cache
    TenantCorsOrigins.invalidate!
  end
end
