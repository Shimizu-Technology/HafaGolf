# frozen_string_literal: true

# One try at paying for an entry. The database allows one open attempt per entry, so there is never
# a second payment page to pay on. It is saved before the processor is called.
class PaymentAttempt < ApplicationRecord
  KINDS = %w[stripe external simulated].freeze
  STATUSES = %w[open paid closed].freeze
  # Why an organizer has to look at a payment that came in.
  REVIEW_REASONS = %w[second_payment paid_after_cancel paid_on_waitlist amount_differs entry_removed].freeze
  # The `problem` saved while the processor hasn't decided yet. Any other problem needs the organizer.
  PROCESSING = "Stripe is still processing this payment"
  # Stripe allows a checkout to stay open 24 hours at most, and keeps an idempotency key at least that long.
  LIFETIME = 23.hours

  belongs_to :organization
  belongs_to :tournament
  belongs_to :registration, optional: true
  belongs_to :golfer, optional: true

  validates :kind, inclusion: { in: KINDS }
  validates :status, inclusion: { in: STATUSES }
  validates :review_reason, inclusion: { in: REVIEW_REASONS }, allow_nil: true
  before_validation { self.idempotency_key ||= "entry-payment-#{SecureRandom.uuid}" }

  scope :open, -> { where(status: "open") }
  # A card payment that came in and hasn't been given back in full.
  scope :card_money_kept, -> { where(kind: "stripe", status: "paid").where("refunded_cents < COALESCE(paid_amount_cents, 1)") }
  scope :needing_review, -> { where(status: "paid", reviewed_at: nil).where.not(review_reason: nil).where("refunded_cents < COALESCE(paid_amount_cents, 0)") }

  # Nobody can pay on its page after this. A checkout from before attempts were kept didn't save its own time.
  def page_closes_at = (expires_at || created_at + 24.hours if stripe?)
  def processing? = open? && problem == PROCESSING
  def open? = status == "open"
  def paid? = status == "paid"
  def stripe? = kind == "stripe"
  def external? = kind == "external"
  def simulated? = kind == "simulated"
end
