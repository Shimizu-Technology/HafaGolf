module Api
  module V1
    # The page behind an emailed payment link, /pay/:token. It works for a golfer or a team registration.
    class PaymentLinksController < ApplicationController
      # GET /api/v1/payment_links/:token
      def show
        record = find_payable or return

        if record.payment_status == "paid"
          render json: {
            error: "This payment has already been completed", code: "already_paid", already_paid: true,
            golfer: { name: TenantContext.with_organization(organization_id(record)) { record.name } }
          }, status: :unprocessable_entity
          return
        end
        if record.registration_status == "cancelled"
          render json: { error: "This registration has been cancelled", code: "not_payable" }, status: :unprocessable_entity
          return
        end

        body = TenantContext.with_organization(organization_id(record)) do
          entry = Payments::Entry.for(record.class.find(record.id))
          next if entry.amount_due_cents.nil?

          tournament = entry.tournament
          {
            golfer: { id: record.id, name: entry.primary.name, registration_status: entry.primary.registration_status },
            tournament: { id: tournament.id, name: tournament.name, slug: tournament.slug, location_name: tournament.location_name,
                          event_date: tournament.event_date, status: tournament.status,
                          tentative_date: tournament.tentative_date, tentative_price: tournament.tentative_price,
                          contact_name: tournament.contact_name, contact_phone: tournament.contact_phone, contact_email: tournament.contact_email },
            state: state_of(entry),
            pay_with: way_to_pay(entry),
            entry_fee_cents: entry.amount_due_cents,
            entry_fee_dollars: entry.amount_due_cents / 100.0,
            # What the total is made of, for the page to show before anyone pays.
            amount_lines: entry.amount_lines.as_json
          }
        end
        response.set_header("Cache-Control", "no-store")
        return render_payment_answer(Payments::EntryPayments::Answer.new(code: :amount_unknown), record) unless body

        render json: body
      end

      # POST /api/v1/payment_links/:token/checkout
      # The same service as every other way to pay, so a link and the sign-up page share one attempt.
      def create_checkout
        record = find_payable or return

        way = TenantContext.with_organization(organization_id(record)) { way_to_pay(Payments::Entry.for(record.class.find(record.id))) }
        answer = Payments::EntryPayments.for(record, organization_id: organization_id(record)).start(
          kind: way == "outside_page" ? "external" : "stripe",
          expected_amount: params[:expected_amount_cents],
          cancel_path: "/pay/#{CGI.escape(params[:token].to_s)}"
        )
        render_payment_answer(answer, record)
      end

      private

      def find_payable
        record = find_by_payment_token(params[:token])
        unless record
          render json: { error: "Invalid or expired payment link", code: "link_not_found" }, status: :not_found
          return
        end

        record if verify_tenant_match!(organization_id(record), status: :not_found, message: "Invalid or expired payment link")
      end

      def organization_id(record) = record.tournament.organization_id

      def state_of(entry)
        if entry.paid? then "paid"
        elsif entry.refunded? then "closed"
        elsif entry.cancelled? then "cancelled"
        elsif entry.waitlist? then "waitlist"
        elsif entry.pending? || entry.attempts.open.exists?(kind: "external") then "checking"
        else "unpaid"
        end
      end

      def way_to_pay(entry)
        config = Organization.find(entry.tournament.organization_id).effective_payment_config
        if config.stripe_mode? then "card"
        elsif entry.outside_page_url(config) then "outside_page"
        else "organizer"
        end
      end
    end
  end
end
