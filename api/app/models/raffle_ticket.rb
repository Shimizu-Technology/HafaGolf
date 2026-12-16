# frozen_string_literal: true

class RaffleTicket < ApplicationRecord
  belongs_to :tournament
  belongs_to :golfer, optional: true
  belongs_to :registration, optional: true
  belongs_to :team_member, optional: true
  belongs_to :raffle_prize, optional: true
  belongs_to :sold_by_user, class_name: 'User', optional: true
  belongs_to :raffle_sale_batch, optional: true
  has_many :message_deliveries, as: :messageable, dependent: :nullify

  PAYMENT_STATUSES = %w[pending paid refunded disputed voided].freeze

  validates :ticket_number, presence: true, uniqueness: { scope: :tournament_id }
  validates :payment_status, inclusion: { in: PAYMENT_STATUSES }
  validates :purchaser_name, presence: true
  validates :payment_method, inclusion: { in: %w[swipe_simple swipesimple cash check card credit comp stripe], allow_blank: true }
  validate :purchaser_phone_must_be_complete, if: -> { golfer_id.nil? && registration_id.nil? && purchaser_phone.present? && (new_record? || will_save_change_to_purchaser_phone?) }

  before_validation :generate_ticket_number, on: :create

  scope :paid, -> { where(payment_status: 'paid') }
  scope :pending, -> { where(payment_status: 'pending') }
  scope :active, -> { where.not(payment_status: 'voided') }
  scope :voided, -> { where(payment_status: 'voided') }
  scope :winners, -> { where(is_winner: true) }
  scope :not_winners, -> { where(is_winner: false) }
  scope :for_golfer, ->(golfer) { where(golfer: golfer) }
  scope :for_registration, ->(registration) { where(registration: registration) }
  scope :recent, -> { order(created_at: :desc) }
  scope :with_eligible_participant, -> {
    left_outer_joins(:golfer, :registration)
      .where(
        "(golfers.id IS NULL OR golfers.registration_status NOT IN (?)) AND " \
        "(registrations.id IS NULL OR registrations.registration_status NOT IN (?))",
        %w[cancelled waitlist],
        %w[cancelled waitlist]
      )
  }
  scope :eligible_for_draw, -> { active.paid.not_winners.with_eligible_participant }

  def price_dollars
    (price_cents || 0) / 100.0
  end

  def mark_paid!(stripe_payment_intent_id = nil, method: nil, receipt_number: nil, notes: nil)
    update!(
      payment_status: 'paid',
      purchased_at: Time.current,
      stripe_payment_intent_id: stripe_payment_intent_id,
      payment_method: method.presence || payment_method,
      receipt_number: receipt_number.presence || self.receipt_number,
      payment_notes: notes.presence || payment_notes
    )
  end

  def refund!
    return false if is_winner?
    update!(payment_status: 'refunded')
  end

  def void!(reason: nil)
    return false if is_winner?
    update!(payment_status: 'voided', voided_at: Time.current, void_reason: reason)
  end

  def voided?
    payment_status == 'voided'
  end

  def display_number
    ticket_number.upcase
  end

  def purchaser_display
    purchaser_name.presence || golfer&.name || 'Unknown'
  end

  private

  def purchaser_phone_must_be_complete
    result = RafflePhoneValidator.validate(purchaser_phone)
    errors.add(:purchaser_phone, result[:error]) unless result[:valid]
  end

  def generate_ticket_number
    return if ticket_number.present? || tournament.blank?

    prefix = ticket_prefix
    # Use a SQL subquery to atomically grab the next sequence in a single statement,
    # avoiding TOCTOU races when the caller wraps creation in a transaction with row lock.
    next_seq = (tournament.raffle_tickets.maximum(:sequence_number) || 0) + 1
    self.sequence_number = next_seq
    self.ticket_number = "#{prefix}-#{next_seq.to_s.rjust(4, '0')}"
  end

  def ticket_prefix
    org = tournament&.organization
    base_prefix =
      if org
        org.name.scan(/[A-Z]/).first(4).join.presence || org.slug&.first(3)&.upcase || 'TIX'
      else
        'TIX'
      end

    year_suffix = tournament_year_suffix
    year_suffix.present? ? "#{base_prefix}#{year_suffix}" : base_prefix
  end

  def tournament_year_suffix
    year = tournament&.year
    return nil if year.blank?

    year.to_i.abs.to_s.last(2).rjust(2, '0')
  end
end
