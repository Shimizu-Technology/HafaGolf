# frozen_string_literal: true

class GolferMailer < ApplicationMailer
  helper PhoneHelper

  # Send confirmation email to golfer after registration (for Pay Later)
  def confirmation_email(golfer)
    @golfer = golfer
    @status = golfer.registration_status
    @is_confirmed = @status == "confirmed"
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @amount_due = golfer.amount_due_cents / 100.0
    @payment_type = golfer.payment_type
    @is_swipe_simple = golfer.payment_type == "swipe_simple"
    @is_employee = golfer.is_employee
    @swipe_simple_url = @tournament&.swipe_simple_url.presence ||
                        @organization&.effective_payment_config&.external_checkout_url.presence
    set_org_branding

    tournament_name = @tournament&.name || "the tournament"
    if !@is_confirmed
      subject = "#{tournament_name} — You've Been Added to the Waitlist"
    elsif @is_swipe_simple
      subject = "#{tournament_name} — Complete Your Payment"
    else
      subject = "#{tournament_name} — Registration Confirmed!"
    end

    mail(to: golfer.email, subject: subject)
  end

  def payment_confirmation_email(golfer)
    @golfer = golfer
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    # The amount accepted travels with the email, so an edit made while it waits to be sent can't change it.
    @entry_fee = (params[:accepted_cents] || golfer.payment_amount_cents || golfer.booked_amount_cents) / 100.0
    set_org_branding

    tournament_name = @tournament&.name || "the event"
    mail(
      to: golfer.email,
      subject: "#{tournament_name} — #{golfer.comp? ? 'Entry' : 'Payment'} Confirmed!"
    )
  end

  # Combined confirmation + payment email for Stripe payments
  def confirmation_with_payment_email(golfer)
    @golfer = golfer
    @status = golfer.registration_status
    @is_confirmed = @status == "confirmed"
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @is_employee = golfer.is_employee
    @entry_fee = (params[:accepted_cents] || golfer.payment_amount_cents || golfer.booked_amount_cents) / 100.0
    set_org_branding

    subject = @is_confirmed ?
      "Registration Confirmed & Payment Received!" :
      "Waitlist Confirmed & Payment Received!"

    mail(to: golfer.email, subject: subject)
  end

  def promotion_email(golfer)
    @golfer = golfer
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @amount_due = golfer.amount_due_cents&./(100.0)
    @swipe_simple_url = @tournament&.swipe_simple_url.presence ||
                        @organization&.effective_payment_config&.external_checkout_url.presence
    set_org_branding

    tournament_name = @tournament&.name || "the event"
    mail(
      to: golfer.email,
      subject: "#{tournament_name} — A Spot Has Opened Up!"
    )
  end

  # Send refund confirmation email. `amount_cents` and `refunded_at` are this refund's; the entry keeps the total and the first day.
  # Without them, as in an email queued before they were sent along, it says what the entry says.
  def refund_confirmation_email(golfer, amount_cents: nil, refunded_at: nil)
    @golfer = golfer
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @refund_amount = (amount_cents || golfer.refund_amount_cents).to_f / 100
    @refunded_at = refunded_at || golfer.refunded_at
    set_org_branding

    mail(
      to: golfer.email,
      subject: "Refund Processed - #{@tournament&.name || 'Golf Tournament'} Registration"
    )
  end

  # Send cancellation confirmation email (for non-refund cancellations). An email queued before `cancelled_at` was sent
  # along takes the day from the entry, unless that is a refund's.
  def cancellation_email(golfer, cancelled_at: nil)
    @golfer = golfer
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @cancelled_at = cancelled_at || (golfer.refunded_at unless golfer.money_given_back?) || Time.current
    set_org_branding

    mail(
      to: golfer.email,
      subject: "Registration Cancelled - #{@tournament&.name || 'Golf Tournament'}"
    )
  end

  # Send scoring access magic link email
  def scoring_access_email(golfer)
    @golfer = golfer
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @magic_link = golfer.magic_link_url
    @group = golfer.group
    @hole_position = golfer.hole_position_label
    set_org_branding

    mail(
      to: golfer.email,
      subject: "Your Scoring Access - #{@tournament&.name || 'Golf Tournament'}"
    )
  end

  # Send payment link email
  def payment_link_email(golfer)
    return if golfer.amount_due_cents.nil? # Its payment was undone after the link was asked for.

    @golfer = golfer
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @amount_due = golfer.amount_due_cents / 100.0
    @amount_lines = golfer.amount_lines
    @payment_link = golfer.payment_link_url
    set_org_branding

    mail(
      to: golfer.email,
      subject: "Complete Your Payment - #{@tournament&.name || 'Golf Tournament'}"
    )
  end

  def partner_confirmation_email(golfer)
    @golfer = golfer
    @tournament = golfer.tournament
    @organization = @tournament&.organization
    @is_swipe_simple = golfer.payment_type == "swipe_simple"
    # Someone on the waitlist has nothing to check in for and nothing to pay.
    @is_waiting = golfer.registration_status == "waitlist"
    set_org_branding

    tournament_name = @tournament&.name || "the tournament"
    mail(
      to: golfer.partner_email,
      subject: "#{tournament_name} — #{@is_waiting ? "You're on the Waitlist" : "You've Been Registered!"}"
    )
  end
end
