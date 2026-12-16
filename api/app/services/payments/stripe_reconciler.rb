# frozen_string_literal: true

module Payments
  # Reconciles Stripe refunds (`charge.refunded`, `refund.updated`, `charge.refund.updated`)
  # and disputes (`charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`)
  # across every HafaGolf money object (Donation, Golfer, Registration, Sponsor, RaffleTicket),
  # plus shared persistence for admin-initiated refunds so admin + webhook paths never double-count.
  #
  # All record mutations execute inside `TenantContext.with_organization(org.id)` with row locking
  # so PostgreSQL RLS policies remain strictly enforced.
  class StripeReconciler
    ACTIVE_REFUND_STATUSES = %w[succeeded pending].freeze
    REVERSED_REFUND_STATUSES = %w[failed canceled].freeze
    WON_DISPUTE_STATUSES = %w[won warning_closed].freeze

    class << self
      def reconcile_charge_refunded(charge, scope_organization_id: nil, expected_mode: nil, account_origin: nil)
        payment_intent_id = extract_id(fetch_field(charge, :payment_intent))
        metadata = fetch_field(charge, :metadata)
        charge_amount = fetch_field(charge, :amount).to_i
        amount_refunded = fetch_field(charge, :amount_refunded).to_i
        refunds_list = extract_refunds_list(charge)
        event_time = latest_refund_timestamp(refunds_list) || timestamp_from(fetch_field(charge, :created)) || Time.current

        records = find_matching_records(
          payment_intent_id: payment_intent_id,
          metadata: metadata,
          scope_organization_id: scope_organization_id
        )

        if records.empty?
          Rails.logger.info("Stripe charge.refunded: no matching HafaGolf record for pi=#{payment_intent_id.presence || 'none'}")
          return []
        end

        reconciled = []
        records.each do |record|
          next unless allowed_for_webhook_context?(
            record,
            scope_organization_id: scope_organization_id,
            expected_mode: expected_mode,
            metadata: metadata
          )

          if record.is_a?(Array)
            # RaffleTicket batch sharing one stripe_payment_intent_id
            reconciled.concat(
              reconcile_raffle_batch_refund(
                record,
                amount_refunded: amount_refunded,
                refunds_list: refunds_list,
                event_time: event_time
              )
            )
          else
            changed = reconcile_single_record_charge_refund(
              record,
              payment_intent_id: payment_intent_id,
              charge_amount: charge_amount,
              amount_refunded: amount_refunded,
              refunds_list: refunds_list,
              event_time: event_time,
              account_origin: account_origin
            )
            reconciled << record if changed
          end
        end
        reconciled
      end

      def reconcile_refund_updated(refund, scope_organization_id: nil, expected_mode: nil, account_origin: nil)
        payment_intent_id = extract_id(fetch_field(refund, :payment_intent))
        metadata = fetch_field(refund, :metadata)
        refund_id = fetch_field(refund, :id).to_s.strip
        refund_amount = fetch_field(refund, :amount).to_i
        refund_status = fetch_field(refund, :status).to_s.strip.downcase
        refund_reason = fetch_field(refund, :reason).to_s.strip.presence
        event_time = timestamp_from(fetch_field(refund, :created)) || Time.current

        return [] if refund_id.blank?

        records = find_matching_records(
          payment_intent_id: payment_intent_id,
          metadata: metadata,
          scope_organization_id: scope_organization_id
        )

        if records.empty?
          Rails.logger.info("Stripe refund.updated #{refund_id}: no matching HafaGolf record for pi=#{payment_intent_id.presence || 'none'}")
          return []
        end

        reconciled = []
        records.each do |record|
          next unless allowed_for_webhook_context?(
            record,
            scope_organization_id: scope_organization_id,
            expected_mode: expected_mode,
            metadata: metadata
          )

          if record.is_a?(Array)
            if REVERSED_REFUND_STATUSES.include?(refund_status)
              reconciled.concat(
                reconcile_raffle_batch_refund_reversal(record, refund_id: refund_id, refund_status: refund_status)
              )
            elsif ACTIVE_REFUND_STATUSES.include?(refund_status) || refund_status.blank?
              reconciled.concat(
                reconcile_raffle_batch_refund(
                  record,
                  amount_refunded: refund_amount,
                  refunds_list: [{ id: refund_id, amount: refund_amount, status: refund_status.presence || "succeeded", created: event_time.to_i }],
                  event_time: event_time
                )
              )
            end
          else
            changed = reconcile_single_record_refund_update(
              record,
              payment_intent_id: payment_intent_id,
              refund_id: refund_id,
              refund_amount: refund_amount,
              refund_status: refund_status,
              refund_reason: refund_reason,
              event_time: event_time,
              account_origin: account_origin
            )
            reconciled << record if changed
          end
        end
        reconciled
      end

      def reconcile_dispute(dispute, event_type:, scope_organization_id: nil, expected_mode: nil, account_origin: nil)
        payment_intent_id = extract_id(fetch_field(dispute, :payment_intent))
        metadata = fetch_field(dispute, :metadata)
        dispute_id = fetch_field(dispute, :id).to_s.strip
        dispute_status = fetch_field(dispute, :status).to_s.strip.downcase.presence || "needs_response"
        dispute_reason = fetch_field(dispute, :reason).to_s.strip.presence
        dispute_amount = fetch_field(dispute, :amount).to_i
        event_time = timestamp_from(fetch_field(dispute, :created)) || Time.current
        resolved_won = event_type == "charge.dispute.closed" && WON_DISPUTE_STATUSES.include?(dispute_status)

        records = find_matching_records(
          payment_intent_id: payment_intent_id,
          metadata: metadata,
          scope_organization_id: scope_organization_id
        )

        if records.empty?
          Rails.logger.info("Stripe #{event_type} #{dispute_id}: no matching HafaGolf record for pi=#{payment_intent_id.presence || 'none'}")
          return []
        end

        reconciled = []
        records.each do |record|
          next unless allowed_for_webhook_context?(
            record,
            scope_organization_id: scope_organization_id,
            expected_mode: expected_mode,
            metadata: metadata
          )

          if record.is_a?(Array)
            reconciled.concat(
              reconcile_raffle_batch_dispute(
                record,
                dispute_id: dispute_id,
                dispute_status: dispute_status,
                dispute_reason: dispute_reason,
                resolved_won: resolved_won,
                event_time: event_time
              )
            )
          else
            changed = reconcile_single_record_dispute(
              record,
              payment_intent_id: payment_intent_id,
              dispute_id: dispute_id,
              dispute_status: dispute_status,
              dispute_reason: dispute_reason,
              dispute_amount: dispute_amount,
              resolved_won: resolved_won,
              event_time: event_time,
              account_origin: account_origin
            )
            reconciled << record if changed
          end
        end
        reconciled
      end

      # Shared persistence helper for admin-initiated refunds (Stripe or offline).
      # Records `stripe_refund_id` inside `stripe_refund_ids` so subsequent Stripe webhooks
      # (`charge.refunded`, `refund.updated`) reconcile idempotently with zero double-counting.
      def apply_admin_refund!(record:, amount_cents:, admin:, refund_id: nil, reason: nil, refunded_at: Time.current)
        org = organization_for(record)
        raise ArgumentError, "Cannot resolve organization for #{record.class.name}##{record.id}" unless org

        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            record.lock!
            gross = record_charge_cents(record)
            refund_map = (record.stripe_refund_ids || {}).dup

            new_refund_total =
              if refund_id.present?
                refund_map[refund_id.to_s] = amount_cents.to_i
                # Preserve any prior offline refunds while never double-counting known Stripe refund IDs
                prior_stripe = (record.stripe_refund_ids || {}).values.sum(&:to_i)
                offline_portion = [record.refund_amount_cents.to_i - prior_stripe, 0].max
                offline_portion + refund_map.values.sum(&:to_i)
              else
                record.refund_amount_cents.to_i + amount_cents.to_i
              end

            clamped_total = gross.positive? ? [new_refund_total, gross].min : new_refund_total
            is_full = gross.positive? && clamped_total >= gross

            attrs = {
              refund_amount_cents: clamped_total,
              refunded_at: record.refunded_at || refunded_at,
              stripe_refund_ids: refund_map
            }
            attrs[:stripe_refund_id] = refund_id if refund_id.present? && record.respond_to?(:stripe_refund_id=)
            attrs[:refund_reason] = reason if reason.present? && record.respond_to?(:refund_reason=)
            attrs[:refunded_by_id] = admin.id if admin&.id.present? && record.respond_to?(:refunded_by_id=)

            if is_full
              attrs[:payment_status] = "refunded"
              apply_full_refund_side_effects!(record, attrs)
            end

            record.update!(attrs)
            sync_bridged_pair_refund!(record, attrs)

            ActivityLog.log(
              admin: admin,
              action: refund_activity_action(record),
              target: record,
              tournament: tournament_for(record),
              organization: org,
              details: format_refund_log_details(record, amount_cents: amount_cents.to_i, cumulative_cents: clamped_total, full: is_full, source: "admin"),
              metadata: {
                source: "admin",
                refund_id: refund_id,
                amount_cents: amount_cents.to_i,
                cumulative_refund_cents: clamped_total,
                full_refund: is_full,
                reason: reason
              }.compact
            )
          end
        end

        record
      end

      private

      def reconcile_single_record_charge_refund(record, payment_intent_id:, charge_amount:, amount_refunded:, refunds_list:, event_time:, account_origin: nil)
        org = organization_for(record)
        return false unless org

        changed = false
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            record.lock!

            gross = record_charge_cents(record, fallback: charge_amount)
            refund_map = (record.stripe_refund_ids || {}).dup
            latest_refund_id = record.stripe_refund_id
            latest_reason = record.respond_to?(:refund_reason) ? record.refund_reason : nil

            refunds_list.each do |r|
              r_id = fetch_field(r, :id).to_s.strip
              next if r_id.blank?

              r_status = fetch_field(r, :status).to_s.strip.downcase
              if REVERSED_REFUND_STATUSES.include?(r_status)
                refund_map.delete(r_id)
              else
                refund_map[r_id] = fetch_field(r, :amount).to_i
                latest_refund_id = r_id
                latest_reason ||= fetch_field(r, :reason).to_s.strip.presence
              end
            end

            map_total = refund_map.values.sum(&:to_i)
            existing_total = record.refund_amount_cents.to_i
            # Monotonic max prevents stale out-of-order charge.refunded from regressing a fuller refund
            candidate_total = [existing_total, amount_refunded, map_total].max
            clamped_total = gross.positive? ? [candidate_total, gross].min : candidate_total
            is_full = gross.positive? && clamped_total >= gross

            attrs = build_refund_attributes(
              record: record,
              payment_intent_id: payment_intent_id,
              gross: gross,
              clamped_total: clamped_total,
              is_full: is_full,
              refund_map: refund_map,
              latest_refund_id: latest_refund_id,
              latest_reason: latest_reason,
              event_time: event_time,
              account_origin: account_origin
            )

            next if no_material_change?(record, attrs)

            apply_full_refund_side_effects!(record, attrs) if is_full
            record.update!(attrs)
            sync_bridged_pair_refund!(record, attrs)
            changed = true

            log_webhook_refund(
              record: record,
              org: org,
              refund_id: latest_refund_id,
              amount_cents: [clamped_total - existing_total, 0].max,
              cumulative_cents: clamped_total,
              full: is_full,
              event_name: "charge.refunded"
            )
          end
        end

        changed
      end

      def reconcile_single_record_refund_update(record, payment_intent_id:, refund_id:, refund_amount:, refund_status:, refund_reason:, event_time:, account_origin: nil)
        org = organization_for(record)
        return false unless org

        changed = false
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            record.lock!

            gross = record_charge_cents(record)
            refund_map = (record.stripe_refund_ids || {}).dup
            existing_total = record.refund_amount_cents.to_i

            if REVERSED_REFUND_STATUSES.include?(refund_status)
              next unless refund_map.key?(refund_id) || record.stripe_refund_id == refund_id

              removed_amount = refund_map.delete(refund_id).to_i
              removed_amount = refund_amount if removed_amount.zero?
              new_total = refund_map.any? ? refund_map.values.sum(&:to_i) : [existing_total - removed_amount, 0].max
              clamped_total = gross.positive? ? [new_total, gross].min : [new_total, 0].max
              is_full = gross.positive? && clamped_total >= gross

              attrs = {
                refund_amount_cents: clamped_total,
                stripe_refund_ids: refund_map,
                stripe_refund_id: refund_map.keys.last
              }
              attrs[:refunded_at] = nil if clamped_total.zero?
              if record.payment_status == "refunded" && !is_full
                attrs[:payment_status] = "paid"
                attrs[:active] = true if record.is_a?(Sponsor)
                if (record.is_a?(Golfer) || record.is_a?(Registration)) && record.registration_status == "cancelled"
                  attrs[:registration_status] = "confirmed"
                end
              end

              next if no_material_change?(record, attrs)

              record.update!(attrs)
              sync_bridged_pair_refund!(record, attrs)
              changed = true

              ActivityLog.log(
                admin: nil,
                action: refund_activity_action(record),
                target: record,
                tournament: tournament_for(record),
                organization: org,
                details: "Reversed Stripe refund #{refund_id} (#{refund_status}) for #{record_label(record)} (remaining refunded: $#{format('%.2f', clamped_total / 100.0)})",
                metadata: {
                  source: "stripe_webhook",
                  event_type: "refund.updated",
                  refund_id: refund_id,
                  refund_status: refund_status,
                  cumulative_refund_cents: clamped_total
                }.compact
              )
            elsif ACTIVE_REFUND_STATUSES.include?(refund_status) || refund_status.blank?
              refund_map[refund_id] = refund_amount
              map_total = refund_map.values.sum(&:to_i)
              candidate_total = [existing_total, map_total].max
              clamped_total = gross.positive? ? [candidate_total, gross].min : candidate_total
              is_full = gross.positive? && clamped_total >= gross

              attrs = build_refund_attributes(
                record: record,
                payment_intent_id: payment_intent_id,
                gross: gross,
                clamped_total: clamped_total,
                is_full: is_full,
                refund_map: refund_map,
                latest_refund_id: refund_id,
                latest_reason: refund_reason,
                event_time: event_time,
                account_origin: account_origin
              )

              next if no_material_change?(record, attrs)

              apply_full_refund_side_effects!(record, attrs) if is_full
              record.update!(attrs)
              sync_bridged_pair_refund!(record, attrs)
              changed = true

              log_webhook_refund(
                record: record,
                org: org,
                refund_id: refund_id,
                amount_cents: refund_amount,
                cumulative_cents: clamped_total,
                full: is_full,
                event_name: "refund.updated"
              )
            end
          end
        end

        changed
      end

      def reconcile_single_record_dispute(record, payment_intent_id:, dispute_id:, dispute_status:, dispute_reason:, dispute_amount:, resolved_won:, event_time:, account_origin: nil)
        org = organization_for(record)
        return false unless org

        changed = false
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            record.lock!

            gross = record_charge_cents(record, fallback: dispute_amount)
            fully_refunded = gross.positive? && record.refund_amount_cents.to_i >= gross

            attrs = {
              dispute_id: dispute_id.presence || record.dispute_id,
              dispute_status: dispute_status
            }
            if payment_intent_id.present? && record.stripe_payment_intent_id.blank?
              attrs[:stripe_payment_intent_id] = payment_intent_id
            end
            if account_origin.present? && record.respond_to?(:stripe_account_origin=) && record.stripe_account_origin.blank?
              attrs[:stripe_account_origin] = account_origin
            end

            if resolved_won
              attrs[:payment_status] = fully_refunded ? "refunded" : "paid"
              attrs[:active] = true if record.is_a?(Sponsor) && attrs[:payment_status] == "paid"
            else
              attrs[:payment_status] = "disputed"
              attrs[:disputed_at] = record.disputed_at || event_time
              attrs[:active] = false if record.is_a?(Sponsor)
            end

            next if no_material_change?(record, attrs)

            record.update!(attrs)
            sync_bridged_pair_dispute!(record, attrs)
            changed = true

            ActivityLog.log(
              admin: nil,
              action: resolved_won ? "payment_dispute_resolved" : "payment_disputed",
              target: record,
              tournament: tournament_for(record),
              organization: org,
              details: resolved_won ?
                "Stripe dispute #{dispute_id} resolved (#{dispute_status}) for #{record_label(record)}" :
                "Stripe dispute #{dispute_id} (#{dispute_status}#{dispute_reason ? ": #{dispute_reason}" : ''}) opened for #{record_label(record)}",
              metadata: {
                source: "stripe_webhook",
                dispute_id: dispute_id,
                dispute_status: dispute_status,
                dispute_reason: dispute_reason,
                amount_cents: dispute_amount.positive? ? dispute_amount : gross
              }.compact
            )
          end
        end

        changed
      end

      def reconcile_raffle_batch_refund(tickets, amount_refunded:, refunds_list:, event_time:)
        return [] if tickets.empty?

        org = tickets.first.tournament&.organization
        return [] unless org

        latest_refund_id = refunds_list.reverse_each.map { |r| fetch_field(r, :id).to_s.strip }.find(&:present?)
        updated_tickets = []

        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            locked = RaffleTicket.where(id: tickets.map(&:id)).order(:id).lock.to_a
            batch_gross = locked.sum { |t| t.price_cents.to_i }
            already_refunded = locked.select { |t| t.payment_status == "refunded" }.sum { |t| t.price_cents.to_i }
            target_refund = [amount_refunded, batch_gross].min
            remaining_to_refund = [target_refund - already_refunded, 0].max

            candidates = locked.select { |t| t.payment_status != "refunded" && !t.is_winner? }.reverse
            if target_refund >= batch_gross && batch_gross.positive?
              to_refund = candidates
            else
              to_refund = []
              acc = 0
              candidates.each do |ticket|
                price = ticket.price_cents.to_i
                next if price <= 0 || acc + price > remaining_to_refund

                to_refund << ticket
                acc += price
              end
            end

            to_refund.each do |ticket|
              ticket.update!(
                payment_status: "refunded",
                refunded_at: ticket.refunded_at || event_time,
                stripe_refund_id: latest_refund_id.presence || ticket.stripe_refund_id
              )
              updated_tickets << ticket
            end

            if updated_tickets.any?
              ActivityLog.log(
                admin: nil,
                action: "raffle_ticket_refunded",
                target: updated_tickets.first,
                tournament: updated_tickets.first.tournament,
                organization: org,
                details: "Refunded #{updated_tickets.size} raffle ticket(s) via Stripe webhook ($#{format('%.2f', target_refund / 100.0)})",
                metadata: {
                  source: "stripe_webhook",
                  refund_id: latest_refund_id,
                  ticket_ids: updated_tickets.map(&:id),
                  amount_cents: target_refund
                }.compact
              )
            end
          end
        end

        updated_tickets
      end

      def reconcile_raffle_batch_refund_reversal(tickets, refund_id:, refund_status:)
        return [] if tickets.empty? || refund_id.blank?

        org = tickets.first.tournament&.organization
        return [] unless org

        reverted = []
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            locked = RaffleTicket.where(id: tickets.map(&:id)).order(:id).lock.to_a
            locked.each do |ticket|
              next unless ticket.payment_status == "refunded" && ticket.stripe_refund_id == refund_id

              ticket.update!(payment_status: "paid", refunded_at: nil, stripe_refund_id: nil)
              reverted << ticket
            end

            if reverted.any?
              ActivityLog.log(
                admin: nil,
                action: "raffle_ticket_refunded",
                target: reverted.first,
                tournament: reverted.first.tournament,
                organization: org,
                details: "Reversed Stripe refund #{refund_id} (#{refund_status}) for #{reverted.size} raffle ticket(s)",
                metadata: {
                  source: "stripe_webhook",
                  event_type: "refund.updated",
                  refund_id: refund_id,
                  refund_status: refund_status,
                  ticket_ids: reverted.map(&:id)
                }.compact
              )
            end
          end
        end

        reverted
      end

      def reconcile_raffle_batch_dispute(tickets, dispute_id:, dispute_status:, dispute_reason:, resolved_won:, event_time:)
        return [] if tickets.empty?

        org = tickets.first.tournament&.organization
        return [] unless org

        updated_tickets = []
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            locked = RaffleTicket.where(id: tickets.map(&:id)).order(:id).lock.to_a
            locked.each do |ticket|
              next if ticket.is_winner? && !resolved_won

              target_status = resolved_won ? "paid" : "disputed"
              next if resolved_won && ticket.payment_status != "disputed"

              attrs = {
                payment_status: target_status,
                dispute_id: dispute_id.presence || ticket.dispute_id,
                dispute_status: dispute_status
              }
              attrs[:disputed_at] = ticket.disputed_at || event_time unless resolved_won

              next if no_material_change?(ticket, attrs)

              ticket.update!(attrs)
              updated_tickets << ticket
            end

            if updated_tickets.any?
              ActivityLog.log(
                admin: nil,
                action: resolved_won ? "payment_dispute_resolved" : "payment_disputed",
                target: updated_tickets.first,
                tournament: updated_tickets.first.tournament,
                organization: org,
                details: resolved_won ?
                  "Stripe dispute #{dispute_id} resolved (#{dispute_status}) for #{updated_tickets.size} raffle ticket(s)" :
                  "Stripe dispute #{dispute_id} (#{dispute_status}) opened for #{updated_tickets.size} raffle ticket(s)",
                metadata: {
                  source: "stripe_webhook",
                  dispute_id: dispute_id,
                  dispute_status: dispute_status,
                  dispute_reason: dispute_reason,
                  ticket_ids: updated_tickets.map(&:id)
                }.compact
              )
            end
          end
        end

        updated_tickets
      end

      def build_refund_attributes(record:, payment_intent_id:, gross:, clamped_total:, is_full:, refund_map:, latest_refund_id:, latest_reason:, event_time:, account_origin: nil)
        attrs = {
          refund_amount_cents: clamped_total,
          stripe_refund_ids: refund_map
        }
        attrs[:refunded_at] = record.refunded_at || event_time if clamped_total.positive?
        attrs[:stripe_refund_id] = latest_refund_id if latest_refund_id.present? && record.respond_to?(:stripe_refund_id=)
        if latest_reason.present? && record.respond_to?(:refund_reason=) && record.refund_reason.blank?
          attrs[:refund_reason] = latest_reason
        end
        if payment_intent_id.present? && record.stripe_payment_intent_id.blank?
          attrs[:stripe_payment_intent_id] = payment_intent_id
        end
        if account_origin.present? && record.respond_to?(:stripe_account_origin=) && record.stripe_account_origin.blank?
          attrs[:stripe_account_origin] = account_origin
        end

        # Backfill gross amount on out-of-order events where checkout.session.completed hasn't landed yet
        if gross.positive?
          if record.is_a?(Donation) && record.amount_cents.to_i <= 0
            attrs[:amount_cents] = gross
          elsif record.respond_to?(:payment_amount_cents=) && record.payment_amount_cents.to_i <= 0
            attrs[:payment_amount_cents] = gross
          end
        end

        unless record.payment_status == "disputed"
          if is_full
            attrs[:payment_status] = "refunded"
          elsif clamped_total.positive? && record.payment_status.in?(%w[pending unpaid])
            # Out-of-order partial refund arrived before checkout.session.completed
            attrs[:payment_status] = "paid"
            attrs[:paid_at] = record.paid_at || event_time if record.respond_to?(:paid_at=)
          end
        end

        attrs
      end

      def apply_full_refund_side_effects!(record, attrs)
        case record
        when Golfer
          attrs[:registration_status] = "cancelled"
          record.clear_group_assignment! if record.group_id.present?
          record.release_employee_number!
          record.raffle_tickets.where(price_cents: [0, nil]).find_each do |ticket|
            ticket.refund! unless ticket.is_winner? || ticket.payment_status == "refunded"
          end
        when Registration
          attrs[:registration_status] = "cancelled"
          attrs[:group_id] = nil
          record.release_claimed_employee_numbers!
          record.raffle_tickets.where(price_cents: [0, nil]).find_each do |ticket|
            ticket.refund! unless ticket.is_winner? || ticket.payment_status == "refunded"
          end
        when Sponsor
          attrs[:active] = false
        end
      end

      def sync_bridged_pair_refund!(record, attrs)
        if record.is_a?(Golfer) && record.registration.present?
          reg = record.registration
          sync_attrs = attrs.slice(:payment_status, :registration_status, :refund_amount_cents, :refunded_at, :stripe_refund_id, :stripe_refund_ids, :refund_reason, :refunded_by_id)
          sync_attrs[:group_id] = nil if attrs[:registration_status] == "cancelled"
          reg.update!(sync_attrs) if sync_attrs.any?
        elsif record.is_a?(Registration) && record.golfer.present?
          golfer = record.golfer
          sync_attrs = attrs.slice(:payment_status, :registration_status, :refund_amount_cents, :refunded_at, :stripe_refund_id, :stripe_refund_ids, :refund_reason, :refunded_by_id)
          golfer.clear_group_assignment! if attrs[:registration_status] == "cancelled" && golfer.group_id.present?
          golfer.update!(sync_attrs) if sync_attrs.any?
        end
      end

      def sync_bridged_pair_dispute!(record, attrs)
        sync_attrs = attrs.slice(:payment_status, :dispute_id, :dispute_status, :disputed_at, :stripe_payment_intent_id, :stripe_account_origin)
        return if sync_attrs.empty?

        if record.is_a?(Golfer) && record.registration.present?
          record.registration.update!(sync_attrs)
        elsif record.is_a?(Registration) && record.golfer.present?
          record.golfer.update!(sync_attrs)
        end
      end

      def find_matching_records(payment_intent_id:, metadata:, scope_organization_id:)
        matches = []
        seen = Set.new
        matched_golfer_ids = Set.new

        add_match = lambda do |record|
          return unless record

          if record.is_a?(Registration) && record.golfer_id.present? && matched_golfer_ids.include?(record.golfer_id)
            return
          end

          key = [record.class.name, record.id]
          return if seen.include?(key)

          seen.add(key)
          matched_golfer_ids.add(record.id) if record.is_a?(Golfer)
          matches << record
        end

        if payment_intent_id.present?
          scoped_donations(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each(&add_match)
          scoped_golfers(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each(&add_match)
          scoped_registrations(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each(&add_match)
          scoped_sponsors(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each(&add_match)

          raffle_batch = scoped_raffle_tickets(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).to_a
          matches << raffle_batch if raffle_batch.any?
        end

        # Out-of-order fallback via PaymentIntent/Charge metadata when checkout.session.completed has not landed yet
        if matches.empty? && metadata.present?
          donation_id = metadata_value(metadata, :donation_id)
          add_match.call(scoped_donations(scope_organization_id).find_by(id: donation_id)) if donation_id.present?

          sponsor_id = metadata_value(metadata, :sponsor_id)
          add_match.call(scoped_sponsors(scope_organization_id).find_by(id: sponsor_id)) if sponsor_id.present?

          registration_id = metadata_value(metadata, :registration_id)
          add_match.call(scoped_registrations(scope_organization_id).find_by(id: registration_id)) if registration_id.present?

          golfer_id = metadata_value(metadata, :golfer_id)
          add_match.call(scoped_golfers(scope_organization_id).find_by(id: golfer_id)) if golfer_id.present?
        end

        matches
      end

      def allowed_for_webhook_context?(record, scope_organization_id:, expected_mode:, metadata:)
        sample = record.is_a?(Array) ? record.first : record
        org = organization_for(sample)
        return false unless org

        if scope_organization_id.present? && org.id.to_s != scope_organization_id.to_s
          return false
        end

        metadata_org_id = metadata_value(metadata, :organization_id)
        if metadata_org_id.present? && metadata_org_id.to_s != org.id.to_s
          Rails.logger.warn("Stripe webhook org metadata mismatch for #{sample.class.name}##{sample.id}; ignoring")
          return false
        end

        payment_config = org.effective_payment_config
        if expected_mode.present? && payment_config.payment_mode != expected_mode
          Rails.logger.warn("Stripe webhook mode mismatch for #{sample.class.name}##{sample.id} org #{org.id} (expected #{expected_mode}, got #{payment_config.payment_mode}); ignoring")
          return false
        end

        if sample.respond_to?(:stripe_account_origin) && sample.stripe_account_origin.present?
          origin = sample.stripe_account_origin.to_s
          return false if expected_mode == "platform_collect" && (origin.start_with?("client_processor:") || origin.start_with?("legacy_"))
          return false if expected_mode == "client_processor" && origin.start_with?("platform_")
        end

        true
      end

      def scoped_donations(scope_organization_id)
        scope = Donation.includes(:organization, :tournament)
        scope = scope.where(organization_id: scope_organization_id) if scope_organization_id.present?
        scope
      end

      def scoped_golfers(scope_organization_id)
        scope = Golfer.includes(:registration, tournament: :organization)
        if scope_organization_id.present?
          scope = scope.joins(:tournament).where(tournaments: { organization_id: scope_organization_id })
        end
        scope
      end

      def scoped_registrations(scope_organization_id)
        scope = Registration.includes(:golfer, :team_members, tournament: :organization)
        scope = scope.where(organization_id: scope_organization_id) if scope_organization_id.present?
        scope
      end

      def scoped_sponsors(scope_organization_id)
        scope = Sponsor.includes(:sponsor_tier, tournament: :organization)
        if scope_organization_id.present?
          scope = scope.joins(:tournament).where(tournaments: { organization_id: scope_organization_id })
        end
        scope
      end

      def scoped_raffle_tickets(scope_organization_id)
        scope = RaffleTicket.includes(tournament: :organization)
        if scope_organization_id.present?
          scope = scope.joins(:tournament).where(tournaments: { organization_id: scope_organization_id })
        end
        scope
      end

      def organization_for(record)
        return record.organization if record.respond_to?(:organization) && record.organization.present?
        return record.tournament.organization if record.respond_to?(:tournament) && record.tournament&.organization.present?

        nil
      end

      def tournament_for(record)
        record.respond_to?(:tournament) ? record.tournament : nil
      end

      def record_charge_cents(record, fallback: 0)
        case record
        when Donation
          val = record.amount_cents.to_i
          val.positive? ? val : fallback.to_i
        when Golfer
          val = record.payment_amount_cents.to_i
          val = record.tournament&.entry_fee.to_i if val <= 0
          val.positive? ? val : fallback.to_i
        when Registration
          val = record.payment_amount_cents.to_i
          val = record.expected_entry_fee_cents + record.add_ons_total_cents if val <= 0
          val.positive? ? val : fallback.to_i
        when Sponsor
          val = record.payment_amount_cents.to_i
          val = record.sponsor_tier&.price_cents.to_i if val <= 0
          val.positive? ? val : fallback.to_i
        else
          fallback.to_i
        end
      end

      def no_material_change?(record, attrs)
        attrs.all? do |key, value|
          current = record.public_send(key)
          if current.is_a?(ActiveSupport::TimeWithZone) || current.is_a?(Time)
            value.present? && current.to_i == value.to_i
          else
            current == value
          end
        end
      end

      def refund_activity_action(record)
        case record
        when Donation then "donation_refunded"
        when Golfer then "golfer_refunded"
        when Registration then "registration_refunded"
        when Sponsor then "sponsor_refunded"
        when RaffleTicket then "raffle_ticket_refunded"
        else "payment_updated"
        end
      end

      def record_label(record)
        case record
        when Donation then "donation ##{record.id} (#{record.donor_name})"
        when Golfer then "golfer #{record.name}"
        when Registration then "registration ##{record.id} (#{record.display_team_name})"
        when Sponsor then "sponsor #{record.name}"
        else "#{record.class.name}##{record.id}"
        end
      end

      def format_refund_log_details(record, amount_cents:, cumulative_cents:, full:, source:)
        kind = full ? "Full refund" : "Partial refund"
        via = source == "admin" ? "via admin" : "via Stripe webhook"
        "$#{format('%.2f', amount_cents / 100.0)} #{kind.downcase} #{via} for #{record_label(record)} (total refunded: $#{format('%.2f', cumulative_cents / 100.0)})"
      end

      def log_webhook_refund(record:, org:, refund_id:, amount_cents:, cumulative_cents:, full:, event_name:)
        ActivityLog.log(
          admin: nil,
          action: refund_activity_action(record),
          target: record,
          tournament: tournament_for(record),
          organization: org,
          details: format_refund_log_details(record, amount_cents: amount_cents.positive? ? amount_cents : cumulative_cents, cumulative_cents: cumulative_cents, full: full, source: "webhook"),
          metadata: {
            source: "stripe_webhook",
            event_type: event_name,
            refund_id: refund_id,
            amount_cents: amount_cents,
            cumulative_refund_cents: cumulative_cents,
            full_refund: full
          }.compact
        )
      end

      def extract_id(value)
        return nil if value.blank?
        return value if value.is_a?(String)
        return fetch_field(value, :id).to_s.presence if value.respond_to?(:[]) || value.respond_to?(:id)

        value.to_s.presence
      end

      def fetch_field(obj, key)
        return nil if obj.nil?
        return obj[key] if obj.is_a?(Hash) && obj.key?(key)
        return obj[key.to_s] if obj.is_a?(Hash) && obj.key?(key.to_s)
        return obj.public_send(key) if obj.respond_to?(key)
        return obj[key] if obj.respond_to?(:[])

        nil
      end

      def metadata_value(metadata, key)
        fetch_field(metadata, key)
      end

      def extract_refunds_list(charge)
        refunds_obj = fetch_field(charge, :refunds)
        return [] unless refunds_obj

        data = fetch_field(refunds_obj, :data)
        return Array(data) if data.present?
        return refunds_obj if refunds_obj.is_a?(Array)

        []
      end

      def latest_refund_timestamp(refunds_list)
        timestamps = refunds_list.filter_map { |r| fetch_field(r, :created) }.map(&:to_i).select(&:positive?)
        timestamps.any? ? Time.zone.at(timestamps.max) : nil
      end

      def timestamp_from(value)
        return nil if value.blank?
        return value if value.is_a?(Time) || value.is_a?(ActiveSupport::TimeWithZone)

        ts = value.to_i
        ts.positive? ? Time.zone.at(ts) : nil
      end
    end
  end
end
