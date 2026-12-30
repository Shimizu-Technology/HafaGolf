# frozen_string_literal: true

module Payments
  # Reconciles Stripe refunds (`charge.refunded`, `refund.updated`, `charge.refund.updated`,
  # `refund.failed`) and disputes (`charge.dispute.created`, `charge.dispute.updated`,
  # `charge.dispute.closed`) across every HafaGolf money object (Donation, Golfer,
  # Registration, Sponsor, RaffleTicket), plus shared persistence for admin-initiated refunds
  # so admin and webhook paths never double-count.
  #
  # Concurrency & RLS invariants:
  # - Every mutation executes inside `TenantContext.with_organization(org.id)` with row locking.
  # - Bridged Golfer <-> Registration pairs always lock in canonical order (Golfer first,
  #   Registration second) to prevent ABBA deadlocks.
  # - Stripe refunds are tracked by `refund_id` inside `stripe_refund_ids` JSONB with terminal
  #   tombstones (`failed`/`canceled`) so stale positive events can never resurrect a failed refund,
  #   and offline refunds are tracked explicitly under `"_offline"` rather than inferred by subtraction.
  class StripeReconciler
    class InvalidRefundError < StandardError; end

    ACTIVE_REFUND_STATUSES = %w[succeeded pending].freeze
    REVERSED_REFUND_STATUSES = %w[failed canceled].freeze
    WON_DISPUTE_STATUSES = %w[won warning_closed].freeze
    TERMINAL_DISPUTE_STATUSES = %w[won lost warning_closed].freeze

    OFFLINE_KEY = "_offline"
    CHARGE_FLOOR_KEY = "_charge_floor"
    OPS_KEY = "_ops"
    RESERVED_KEYS = [OFFLINE_KEY, CHARGE_FLOOR_KEY, OPS_KEY].freeze

    class << self
      # Returns a previously recorded idempotent admin refund operation (if any) for `operation_key`.
      def recorded_operation(record, operation_key)
        return nil if operation_key.blank?

        raw = record.stripe_refund_ids.is_a?(Hash) ? record.stripe_refund_ids : {}
        ops = raw[OPS_KEY]
        ops.is_a?(Hash) ? ops[operation_key.to_s] : nil
      end
      def reconcile_charge_refunded(charge, scope_organization_id: nil, expected_mode: nil, account_origin: nil)
        payment_intent_id = extract_id(fetch_field(charge, :payment_intent))
        metadata = fetch_field(charge, :metadata)
        charge_amount = fetch_field(charge, :amount).to_i
        amount_refunded = fetch_field(charge, :amount_refunded).to_i
        refunds_list = extract_refunds_list(charge)
        # Never use `charge.created` (the original payment date) as `refunded_at`.
        event_time = latest_refund_timestamp(refunds_list) || Time.current
        return [] if extra_payment?(payment_intent_id, scope_organization_id, refunded_cents: amount_refunded)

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
            account_origin: account_origin,
            payment_intent_id: payment_intent_id,
            metadata: metadata
          )

          if record.is_a?(Array)
            reconciled.concat(
              reconcile_raffle_batch_charge_refund(
                record,
                payment_intent_id: payment_intent_id,
                amount_refunded: amount_refunded,
                refunds_list: refunds_list,
                event_time: event_time,
                account_origin: account_origin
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

        failed_refund_id = refund_id if refund_status.in?(REVERSED_REFUND_STATUSES)
        return [] if refund_id.blank? || extra_payment?(payment_intent_id, scope_organization_id, failed_refund_id: failed_refund_id)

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
            account_origin: account_origin,
            payment_intent_id: payment_intent_id,
            metadata: metadata
          )

          if record.is_a?(Array)
            reconciled.concat(
              reconcile_raffle_batch_refund_update(
                record,
                payment_intent_id: payment_intent_id,
                refund_id: refund_id,
                refund_amount: refund_amount,
                refund_status: refund_status,
                event_time: event_time,
                account_origin: account_origin,
                client_operation_key: metadata_value(metadata, :client_operation_key).to_s.strip.presence
              )
            )
          else
            changed = reconcile_single_record_refund_update(
              record,
              payment_intent_id: payment_intent_id,
              refund_id: refund_id,
              refund_amount: refund_amount,
              refund_status: refund_status,
              refund_reason: refund_reason,
              event_time: event_time,
              account_origin: account_origin,
              client_operation_key: metadata_value(metadata, :client_operation_key).to_s.strip.presence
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
        return [] if extra_payment?(payment_intent_id, scope_organization_id)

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
            account_origin: account_origin,
            payment_intent_id: payment_intent_id,
            metadata: metadata
          )

          if record.is_a?(Array)
            reconciled.concat(
              reconcile_raffle_batch_dispute(
                record,
                payment_intent_id: payment_intent_id,
                event_type: event_type,
                dispute_id: dispute_id,
                dispute_status: dispute_status,
                dispute_reason: dispute_reason,
                dispute_amount: dispute_amount,
                resolved_won: resolved_won,
                event_time: event_time,
                account_origin: account_origin
              )
            )
          else
            changed = reconcile_single_record_dispute(
              record,
              payment_intent_id: payment_intent_id,
              event_type: event_type,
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

      # Canonical persistence helper for admin-initiated refunds (Stripe or offline).
      # - Validates provider status (`failed`/`canceled` raises InvalidRefundError).
      # - Revalidates offline refund bounds INSIDE the row lock (never silently clamps).
      # - Locks bridged Golfer <-> Registration pairs in canonical order (Golfer -> Registration).
      # - Records Stripe `refund_id` inside `stripe_refund_ids` and offline cents under `"_offline"`,
      #   preventing double-counting when webhooks race ahead of or follow the admin response.
      def apply_admin_refund!(record:, amount_cents:, admin:, refund_id: nil, refund_status: "succeeded", reason: nil, refunded_at: Time.current, clear_group_assignment: true, operation_key: nil)
        org = organization_for(record)
        raise ArgumentError, "Cannot resolve organization for #{record.class.name}##{record.id}" unless org

        normalized_status = refund_status.to_s.strip.downcase.presence || "succeeded"
        if refund_id.present? && REVERSED_REFUND_STATUSES.include?(normalized_status)
          raise InvalidRefundError, "Stripe refund #{refund_id} did not succeed (status: #{normalized_status})."
        end

        op_key = operation_key.to_s.strip.presence

        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            lock_with_bridged_pair!(record)

            gross = record_charge_cents(record)
            refund_map = normalize_refund_map(record)

            # End-to-end idempotency for BOTH offline and Stripe retries using the same client operation key.
            if op_key.present? && refund_map.dig(OPS_KEY, op_key).present?
              backfill = {}
              if reason.present? && record.respond_to?(:refund_reason=) &&
                 (record.refund_reason.blank? || record.refunded_by_id.blank?)
                backfill[:refund_reason] = reason
              end
              backfill[:refunded_by_id] = admin.id if admin&.id.present? && record.respond_to?(:refunded_by_id=) && record.refunded_by_id.blank?
              if backfill.any?
                record.update!(backfill)
                sync_bridged_pair_refund!(record, backfill, clear_group_assignment: clear_group_assignment)
              end
              next
            end

            # The caller's own check, made in the lock that writes the refund.
            yield record if block_given?

            if record.is_a?(Registration) && record.payment_type == "sponsor"
              raise InvalidRefundError, "Sponsor-funded registrations cannot be refunded here; refund the sponsor record instead."
            end

            if refund_id.present?
              existing_entry = refund_map[refund_id.to_s]
              if existing_entry.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(existing_entry["status"])
                raise InvalidRefundError, "Stripe refund #{refund_id} was already marked #{existing_entry['status']}."
              end

              already_recorded_active = existing_entry.is_a?(Hash) && ACTIVE_REFUND_STATUSES.include?(existing_entry["status"])
              refund_map[refund_id.to_s] = { "amount" => amount_cents.to_i, "status" => normalized_status }
              consume_charge_floor!(refund_map, amount_cents.to_i) unless already_recorded_active
              record_operation!(refund_map, op_key, amount_cents: amount_cents.to_i, refund_id: refund_id, status: normalized_status)

              # If a webhook already applied this exact Stripe refund ID, avoid double-counting or duplicate ActivityLog.
              if already_recorded_active
                backfill = { stripe_refund_ids: refund_map }
                if reason.present? && record.respond_to?(:refund_reason=) &&
                   (record.refund_reason.blank? || record.refunded_by_id.blank?)
                  backfill[:refund_reason] = reason
                end
                backfill[:refunded_by_id] = admin.id if admin&.id.present? && record.respond_to?(:refunded_by_id=) && record.refunded_by_id.blank?
                unless no_material_change?(record, backfill)
                  record.update!(backfill)
                  sync_bridged_pair_refund!(record, backfill, clear_group_assignment: clear_group_assignment)
                end
                next
              end

              new_refund_total = compute_total_from_map(refund_map)
              clamped_total = gross.positive? ? [new_refund_total, gross].min : new_refund_total
              is_full = gross.positive? && clamped_total >= gross
            else
              # Offline admin refund: revalidate status and remaining balance strictly UNDER lock.
              remaining = gross.positive? ? [gross - record.refund_amount_cents.to_i, 0].max : 0
              unless record.payment_status == "paid" && remaining.positive?
                raise InvalidRefundError, "Only paid records with a remaining balance can be refunded."
              end
              if amount_cents.to_i <= 0 || amount_cents.to_i > remaining
                raise InvalidRefundError, "Refund amount must be between 1 and #{remaining} cents."
              end

              refund_map[OFFLINE_KEY] = refund_map[OFFLINE_KEY].to_i + amount_cents.to_i
              record_operation!(refund_map, op_key, amount_cents: amount_cents.to_i, refund_id: nil, status: "succeeded")
              clamped_total = compute_total_from_map(refund_map)
              clamped_total = [clamped_total, gross].min if gross.positive?
              is_full = gross.positive? && clamped_total >= gross
            end

            attrs = {
              refund_amount_cents: clamped_total,
              refunded_at: first_refunded_at(record) || refunded_at,
              stripe_refund_ids: refund_map
            }
            attrs[:stripe_refund_id] = refund_id if refund_id.present? && record.respond_to?(:stripe_refund_id=)
            attrs[:refund_reason] = reason if reason.present? && record.respond_to?(:refund_reason=)
            attrs[:refunded_by_id] = admin.id if admin&.id.present? && record.respond_to?(:refunded_by_id=)

            if is_full
              attrs[:payment_status] = "refunded"
              apply_full_refund_side_effects!(record, attrs, clear_group_assignment: clear_group_assignment)
            end

            record.update!(attrs)
            sync_bridged_pair_refund!(record, attrs, clear_group_assignment: clear_group_assignment)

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
                refund_status: refund_id.present? ? normalized_status : nil,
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
            lock_with_bridged_pair!(record)
            next unless binding_matches_under_lock?(record, payment_intent_id: payment_intent_id, account_origin: account_origin)

            gross = record_charge_cents(record, fallback: charge_amount)
            refund_map = normalize_refund_map(record)
            existing_total = record.refund_amount_cents.to_i
            latest_refund_id = record.respond_to?(:stripe_refund_id) ? record.stripe_refund_id : nil
            latest_reason = record.respond_to?(:refund_reason) ? record.refund_reason : nil
            has_tombstones = any_reversed_refunds?(refund_map)

            if refunds_list.any?
              refunds_list.each do |r|
                r_id = fetch_field(r, :id).to_s.strip
                next if r_id.blank?

                r_status = fetch_field(r, :status).to_s.strip.downcase.presence || "succeeded"
                r_amount = fetch_field(r, :amount).to_i
                existing_entry = refund_map[r_id]

                # Terminal tombstone invariant: never resurrect a failed/canceled refund from a stale event.
                if existing_entry.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(existing_entry["status"])
                  next
                end

                if REVERSED_REFUND_STATUSES.include?(r_status)
                  refund_map[r_id] = { "amount" => r_amount, "status" => r_status }
                  has_tombstones = true
                else
                  was_new_active = !existing_entry.is_a?(Hash)
                  refund_map[r_id] = { "amount" => r_amount, "status" => r_status }
                  consume_charge_floor!(refund_map, r_amount) if was_new_active
                  r_op_key = metadata_value(fetch_field(r, :metadata), :client_operation_key).to_s.strip.presence
                  record_operation!(refund_map, r_op_key, amount_cents: r_amount, refund_id: r_id, status: r_status) if r_op_key.present?
                  latest_refund_id = r_id
                  latest_reason ||= fetch_field(r, :reason).to_s.strip.presence
                end
              end
            elsif amount_refunded.positive?
              # Embedded refunds list omitted; track only the unidentified portion above active + tombstoned Stripe IDs
              # so a stale snapshot containing a tombstoned refund can never resurrect those failed cents.
              unidentified = [amount_refunded - active_stripe_total(refund_map) - tombstoned_stripe_total(refund_map), 0].max
              refund_map[CHARGE_FLOOR_KEY] = [refund_map[CHARGE_FLOOR_KEY].to_i, unidentified].max if unidentified.positive?
            end

            map_total = compute_total_from_map(refund_map)
            candidate_total =
              if has_tombstones
                map_total
              else
                [existing_total, amount_refunded, map_total].max
              end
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

            if clamped_total > existing_total || (is_full && record.payment_status_previously_was != "refunded")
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
        end

        changed
      end

      def reconcile_single_record_refund_update(record, payment_intent_id:, refund_id:, refund_amount:, refund_status:, refund_reason:, event_time:, account_origin: nil, client_operation_key: nil)
        org = organization_for(record)
        return false unless org

        changed = false
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            lock_with_bridged_pair!(record)
            next unless binding_matches_under_lock?(record, payment_intent_id: payment_intent_id, account_origin: account_origin)

            gross = record_charge_cents(record)
            refund_map = normalize_refund_map(record)
            existing_total = record.refund_amount_cents.to_i
            existing_entry = refund_map[refund_id]

            if REVERSED_REFUND_STATUSES.include?(refund_status)
              # Already tombstoned with terminal status -> idempotent no-op
              next if existing_entry.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(existing_entry["status"])

              was_tracked_by_id = existing_entry.is_a?(Hash)

              # ALWAYS persist tombstone even on failure-first delivery so stale positive events can NEVER resurrect it!
              refund_map[refund_id] = { "amount" => refund_amount, "status" => refund_status }

              if !was_tracked_by_id && refund_map[CHARGE_FLOOR_KEY].to_i.positive?
                consume_charge_floor!(refund_map, refund_amount)
              end

              new_total = compute_total_from_map(refund_map)
              clamped_total = gross.positive? ? [new_total, gross].min : [new_total, 0].max
              is_full = gross.positive? && clamped_total >= gross

              attrs = {
                refund_amount_cents: clamped_total,
                stripe_refund_ids: refund_map
              }
              if record.respond_to?(:stripe_refund_id=) && (was_tracked_by_id || record.stripe_refund_id == refund_id)
                attrs[:stripe_refund_id] = active_stripe_refund_keys(refund_map).last
              end
              attrs[:refunded_at] = nil if clamped_total.zero? && existing_total.positive?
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

              if clamped_total < existing_total || was_tracked_by_id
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
              end
            elsif ACTIVE_REFUND_STATUSES.include?(refund_status) || refund_status.blank?
              # Terminal tombstone invariant: never resurrect a failed/canceled refund.
              next if existing_entry.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(existing_entry["status"])

              was_already_active = existing_entry.is_a?(Hash) && ACTIVE_REFUND_STATUSES.include?(existing_entry["status"])
              refund_map[refund_id] = { "amount" => refund_amount, "status" => refund_status.presence || "succeeded" }
              consume_charge_floor!(refund_map, refund_amount) unless was_already_active
              record_operation!(refund_map, client_operation_key, amount_cents: refund_amount, refund_id: refund_id, status: refund_status.presence || "succeeded") if client_operation_key.present?
              map_total = compute_total_from_map(refund_map)
              clamped_total = gross.positive? ? [map_total, gross].min : map_total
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

              unless was_already_active && clamped_total == existing_total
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
        end

        changed
      end

      def reconcile_single_record_dispute(record, payment_intent_id:, event_type:, dispute_id:, dispute_status:, dispute_reason:, dispute_amount:, resolved_won:, event_time:, account_origin: nil)
        org = organization_for(record)
        return false unless org

        changed = false
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            lock_with_bridged_pair!(record)
            next unless binding_matches_under_lock?(record, payment_intent_id: payment_intent_id, account_origin: account_origin)

            # Dispute state monotonicity: reject stale open events or terminal overwrites,
            # while allowing Stripe's documented late-win transition (`lost` -> `won`) on `charge.dispute.closed`.
            if dispute_id.present? && record.dispute_id == dispute_id &&
               dispute_transition_blocked?(record.dispute_status.to_s, dispute_status.to_s, resolved_won: resolved_won)
              next
            end
            next if !resolved_won && WON_DISPUTE_STATUSES.include?(dispute_status.to_s)

            gross = record_charge_cents(record, fallback: dispute_amount)
            fully_refunded = gross.positive? && record.refund_amount_cents.to_i >= gross
            effective_dispute_cents = dispute_amount.positive? ? (gross.positive? ? [dispute_amount, gross].min : dispute_amount) : gross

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
              attrs[:dispute_amount_cents] = 0 if record.respond_to?(:dispute_amount_cents=)
              attrs[:active] = true if record.is_a?(Sponsor) && attrs[:payment_status] == "paid"
            else
              attrs[:payment_status] = "disputed"
              attrs[:disputed_at] = record.disputed_at || event_time
              attrs[:dispute_amount_cents] = effective_dispute_cents if record.respond_to?(:dispute_amount_cents=)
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
                event_type: event_type,
                dispute_id: dispute_id,
                dispute_status: dispute_status,
                dispute_reason: dispute_reason,
                amount_cents: effective_dispute_cents
              }.compact
            )
          end
        end

        changed
      end

      def reconcile_raffle_batch_charge_refund(tickets, payment_intent_id:, amount_refunded:, refunds_list:, event_time:, account_origin: nil)
        return [] if tickets.empty? || payment_intent_id.blank?

        org = tickets.first.tournament&.organization
        return [] unless org

        updated_tickets = []
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            locked = RaffleTicket.where(id: tickets.map(&:id)).order(:id).lock.to_a
            next if locked.empty?
            next unless raffle_batch_binding_matches?(locked, payment_intent_id: payment_intent_id, account_origin: account_origin)

            anchor = locked.first
            refund_map = normalize_refund_map(anchor)
            has_tombstones = any_reversed_refunds?(refund_map)
            latest_refund_id = anchor.stripe_refund_id

            if refunds_list.any?
              refunds_list.each do |r|
                r_id = fetch_field(r, :id).to_s.strip
                next if r_id.blank?

                r_status = fetch_field(r, :status).to_s.strip.downcase.presence || "succeeded"
                r_amount = fetch_field(r, :amount).to_i
                existing_entry = refund_map[r_id]
                next if existing_entry.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(existing_entry["status"])

                if REVERSED_REFUND_STATUSES.include?(r_status)
                  refund_map[r_id] = { "amount" => r_amount, "status" => r_status }
                  has_tombstones = true
                else
                  was_new_active = !existing_entry.is_a?(Hash)
                  refund_map[r_id] = { "amount" => r_amount, "status" => r_status }
                  consume_charge_floor!(refund_map, r_amount) if was_new_active
                  latest_refund_id = r_id
                end
              end
            elsif amount_refunded.positive?
              unidentified = [amount_refunded - active_stripe_total(refund_map) - tombstoned_stripe_total(refund_map), 0].max
              refund_map[CHARGE_FLOOR_KEY] = [refund_map[CHARGE_FLOOR_KEY].to_i, unidentified].max if unidentified.positive?
            end

            batch_gross = locked.sum { |t| t.price_cents.to_i }
            existing_batch_refund = locked.sum { |t| t.refund_amount_cents.to_i }
            map_total = compute_total_from_map(refund_map)
            target_total = has_tombstones ? map_total : [existing_batch_refund, amount_refunded, map_total].max
            clamped_total = [target_total, batch_gross].min

            updated_tickets = persist_raffle_batch_refund!(
              locked: locked,
              refund_map: refund_map,
              target_refund_cents: clamped_total,
              latest_refund_id: latest_refund_id,
              event_time: event_time,
              account_origin: account_origin
            )

            if updated_tickets.any? && clamped_total > existing_batch_refund
              ActivityLog.log(
                admin: nil,
                action: "raffle_ticket_refunded",
                target: anchor,
                tournament: anchor.tournament,
                organization: org,
                details: "Reconciled $#{format('%.2f', clamped_total / 100.0)} refund across #{locked.size} raffle ticket(s) via Stripe webhook",
                metadata: {
                  source: "stripe_webhook",
                  event_type: "charge.refunded",
                  refund_id: latest_refund_id,
                  ticket_ids: updated_tickets.map(&:id),
                  amount_cents: clamped_total
                }.compact
              )
            end
          end
        end

        updated_tickets
      end

      def reconcile_raffle_batch_refund_update(tickets, payment_intent_id:, refund_id:, refund_amount:, refund_status:, event_time:, account_origin: nil, client_operation_key: nil)
        return [] if tickets.empty? || refund_id.blank? || payment_intent_id.blank?

        org = tickets.first.tournament&.organization
        return [] unless org

        updated_tickets = []
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            locked = RaffleTicket.where(id: tickets.map(&:id)).order(:id).lock.to_a
            next if locked.empty?
            next unless raffle_batch_binding_matches?(locked, payment_intent_id: payment_intent_id, account_origin: account_origin)

            anchor = locked.first
            refund_map = normalize_refund_map(anchor)
            existing_entry = refund_map[refund_id]
            existing_batch_refund = locked.sum { |t| t.refund_amount_cents.to_i }
            batch_gross = locked.sum { |t| t.price_cents.to_i }

            if REVERSED_REFUND_STATUSES.include?(refund_status)
              next if existing_entry.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(existing_entry["status"])

              was_tracked = existing_entry.is_a?(Hash)

              # ALWAYS persist tombstone even on failure-first delivery so stale positive events can never resurrect it.
              refund_map[refund_id] = { "amount" => refund_amount, "status" => refund_status }
              if !was_tracked && refund_map[CHARGE_FLOOR_KEY].to_i.positive?
                consume_charge_floor!(refund_map, refund_amount)
              end

              clamped_total = [compute_total_from_map(refund_map), batch_gross].min
              latest_refund_id = active_stripe_refund_keys(refund_map).last

              updated_tickets = persist_raffle_batch_refund!(
                locked: locked,
                refund_map: refund_map,
                target_refund_cents: clamped_total,
                latest_refund_id: latest_refund_id,
                event_time: event_time,
                account_origin: account_origin
              )

              if updated_tickets.any? && (clamped_total < existing_batch_refund || was_tracked)
                ActivityLog.log(
                  admin: nil,
                  action: "raffle_ticket_refunded",
                  target: anchor,
                  tournament: anchor.tournament,
                  organization: org,
                  details: "Reversed Stripe refund #{refund_id} (#{refund_status}) for raffle batch (remaining refunded: $#{format('%.2f', clamped_total / 100.0)})",
                  metadata: {
                    source: "stripe_webhook",
                    event_type: "refund.updated",
                    refund_id: refund_id,
                    refund_status: refund_status,
                    ticket_ids: updated_tickets.map(&:id),
                    amount_cents: clamped_total
                  }.compact
                )
              end
            elsif ACTIVE_REFUND_STATUSES.include?(refund_status) || refund_status.blank?
              next if existing_entry.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(existing_entry["status"])

              was_already_active = existing_entry.is_a?(Hash) && ACTIVE_REFUND_STATUSES.include?(existing_entry["status"])
              refund_map[refund_id] = { "amount" => refund_amount, "status" => refund_status.presence || "succeeded" }
              consume_charge_floor!(refund_map, refund_amount) unless was_already_active
              record_operation!(refund_map, client_operation_key, amount_cents: refund_amount, refund_id: refund_id, status: refund_status.presence || "succeeded") if client_operation_key.present?
              clamped_total = [compute_total_from_map(refund_map), batch_gross].min

              updated_tickets = persist_raffle_batch_refund!(
                locked: locked,
                refund_map: refund_map,
                target_refund_cents: clamped_total,
                latest_refund_id: refund_id,
                event_time: event_time,
                account_origin: account_origin
              )

              if updated_tickets.any? && clamped_total != existing_batch_refund
                ActivityLog.log(
                  admin: nil,
                  action: "raffle_ticket_refunded",
                  target: anchor,
                  tournament: anchor.tournament,
                  organization: org,
                  details: "Reconciled $#{format('%.2f', clamped_total / 100.0)} refund across #{locked.size} raffle ticket(s) via Stripe refund.updated",
                  metadata: {
                    source: "stripe_webhook",
                    event_type: "refund.updated",
                    refund_id: refund_id,
                    ticket_ids: updated_tickets.map(&:id),
                    amount_cents: clamped_total
                  }.compact
                )
              end
            end
          end
        end

        updated_tickets
      end

      # Allocates `target_refund_cents` cent-exactly across `locked` raffle tickets so:
      # - `locked.sum(&:refund_amount_cents) == target_refund_cents` (no lost partial cents)
      # - Non-winner tickets absorb refunds first (highest ID first); if target exceeds non-winners,
      #   remaining cents still record on winner tickets without revoking their `is_winner` status.
      # - Ticket `payment_status` becomes `"refunded"` iff allocated >= price_cents (and non-winner),
      #   and reverts to `"paid"` when a refund reversal drops allocated < price_cents.
      def persist_raffle_batch_refund!(locked:, refund_map:, target_refund_cents:, latest_refund_id:, event_time:, account_origin: nil)
        anchor = locked.first
        ordered_for_allocation = locked.reject(&:is_winner?).reverse + locked.select(&:is_winner?).reverse
        allocations = {}
        remaining = target_refund_cents.to_i

        ordered_for_allocation.each do |ticket|
          price = ticket.price_cents.to_i
          alloc = [price, remaining].min
          allocations[ticket.id] = alloc
          remaining -= alloc
        end

        updated = []
        locked.each do |ticket|
          alloc = allocations[ticket.id].to_i
          price = ticket.price_cents.to_i
          full_ticket_refund = price.positive? && alloc >= price

          attrs = {
            refund_amount_cents: alloc,
            stripe_refund_id: alloc.positive? ? (latest_refund_id.presence || ticket.stripe_refund_id) : nil,
            refunded_at: alloc.positive? ? (ticket.refunded_at || event_time) : nil
          }
          attrs[:stripe_refund_ids] = refund_map if ticket.id == anchor.id
          if account_origin.present? && ticket.respond_to?(:stripe_account_origin=) && ticket.stripe_account_origin.blank?
            attrs[:stripe_account_origin] = account_origin
          end

          unless ticket.payment_status == "disputed"
            if full_ticket_refund && !ticket.is_winner?
              attrs[:payment_status] = "refunded"
            elsif ticket.payment_status == "refunded" && !full_ticket_refund
              attrs[:payment_status] = "paid"
            end
          end

          next if no_material_change?(ticket, attrs)

          ticket.update!(attrs)
          updated << ticket
        end

        updated
      end

      def reconcile_raffle_batch_dispute(tickets, payment_intent_id:, event_type:, dispute_id:, dispute_status:, dispute_reason:, dispute_amount:, resolved_won:, event_time:, account_origin: nil)
        return [] if tickets.empty? || payment_intent_id.blank?

        org = tickets.first.tournament&.organization
        return [] unless org

        updated_tickets = []
        TenantContext.with_organization(org.id) do
          ActiveRecord::Base.transaction(requires_new: true) do
            locked = RaffleTicket.where(id: tickets.map(&:id)).order(:id).lock.to_a
            next if locked.empty?
            next unless raffle_batch_binding_matches?(locked, payment_intent_id: payment_intent_id, account_origin: account_origin)

            anchor = locked.first
            next if !resolved_won && WON_DISPUTE_STATUSES.include?(dispute_status.to_s)
            if dispute_id.present? && locked.any? { |t| t.dispute_id == dispute_id && dispute_transition_blocked?(t.dispute_status.to_s, dispute_status.to_s, resolved_won: resolved_won) }
              next
            end

            batch_gross = locked.sum { |t| t.price_cents.to_i }
            effective_dispute_cents = dispute_amount.positive? ? [dispute_amount, batch_gross].min : batch_gross

            # Single-holder invariant: at most ONE ticket in `locked` holds `effective_dispute_cents`.
            # Any previous holder (e.g. winner ticket when a refunded anchor later reverts to paid) is cleared to 0
            # in this same transaction so Settlements::Calculator can never double-count a single dispute.
            holder = if resolved_won
                       nil
                     else
                       locked.find { |t| t.payment_status != "refunded" && !t.is_winner? } ||
                         locked.find { |t| t.payment_status != "refunded" }
                     end

            should_log_audit = false

            locked.each do |ticket|
              if resolved_won
                if ticket.payment_status == "disputed"
                  fully_refunded_ticket = ticket.price_cents.to_i.positive? && ticket.refund_amount_cents.to_i >= ticket.price_cents.to_i && !ticket.is_winner?
                  attrs = {
                    payment_status: fully_refunded_ticket ? "refunded" : "paid",
                    dispute_id: dispute_id.presence || ticket.dispute_id,
                    dispute_status: dispute_status,
                    dispute_amount_cents: 0
                  }
                  if account_origin.present? && ticket.respond_to?(:stripe_account_origin=) && ticket.stripe_account_origin.blank?
                    attrs[:stripe_account_origin] = account_origin
                  end
                  next if no_material_change?(ticket, attrs)

                  ticket.update!(attrs)
                  updated_tickets << ticket
                  should_log_audit = true
                elsif dispute_id.present? && (ticket.id == anchor.id || ticket.dispute_id == dispute_id || ticket.dispute_amount_cents.to_i.positive?)
                  had_open_hold = ticket.dispute_amount_cents.to_i.positive? ||
                                  (ticket.dispute_id == dispute_id && (!TERMINAL_DISPUTE_STATUSES.include?(ticket.dispute_status.to_s) || ticket.dispute_status.to_s == "lost"))
                  attrs = {
                    dispute_id: dispute_id,
                    dispute_status: dispute_status,
                    dispute_amount_cents: 0
                  }
                  if account_origin.present? && ticket.respond_to?(:stripe_account_origin=) && ticket.stripe_account_origin.blank?
                    attrs[:stripe_account_origin] = account_origin
                  end
                  next if no_material_change?(ticket, attrs)

                  ticket.update!(attrs)
                  updated_tickets << ticket
                  should_log_audit = true if had_open_hold
                end
              else
                target_dispute_cents = (holder && ticket.id == holder.id) ? effective_dispute_cents : 0

                if ticket.payment_status == "refunded"
                  # Never overwrite refunded status; only clear any stale dispute_amount_cents.
                  if ticket.dispute_amount_cents.to_i.positive?
                    ticket.update!(dispute_amount_cents: 0)
                    updated_tickets << ticket
                  end
                elsif ticket.is_winner?
                  # Preserve winner status & payment_status; hold exact dispute cents only if this winner is the chosen holder,
                  # and clear any previous winner hold to 0 whenever a non-winner becomes the holder.
                  if holder && ticket.id == holder.id
                    attrs = {
                      dispute_id: dispute_id.presence || ticket.dispute_id,
                      dispute_status: dispute_status,
                      disputed_at: ticket.disputed_at || event_time,
                      dispute_amount_cents: effective_dispute_cents
                    }
                    next if no_material_change?(ticket, attrs)

                    ticket.update!(attrs)
                    updated_tickets << ticket
                    should_log_audit = true
                  elsif ticket.dispute_amount_cents.to_i.positive?
                    ticket.update!(dispute_amount_cents: 0)
                    updated_tickets << ticket
                  end
                else
                  attrs = {
                    payment_status: "disputed",
                    dispute_id: dispute_id.presence || ticket.dispute_id,
                    dispute_status: dispute_status,
                    disputed_at: ticket.disputed_at || event_time,
                    dispute_amount_cents: target_dispute_cents
                  }
                  if account_origin.present? && ticket.respond_to?(:stripe_account_origin=) && ticket.stripe_account_origin.blank?
                    attrs[:stripe_account_origin] = account_origin
                  end
                  next if no_material_change?(ticket, attrs)

                  ticket.update!(attrs)
                  updated_tickets << ticket
                  should_log_audit = true
                end
              end
            end

            if updated_tickets.any? && should_log_audit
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
                  event_type: event_type,
                  dispute_id: dispute_id,
                  dispute_status: dispute_status,
                  dispute_reason: dispute_reason,
                  amount_cents: effective_dispute_cents,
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
        if clamped_total.positive?
          attrs[:refunded_at] = first_refunded_at(record) || event_time
          # Whoever cancelled the entry before didn't give this money back.
          attrs[:refunded_by_id] = nil if record.is_a?(PaidAmount) && !record.money_given_back?
        end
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
            # Out-of-order partial refund arrived before checkout.session.completed.
            # Intentionally leave `paid_at` nil so checkout.session.completed still executes full fulfillment!
            attrs[:payment_status] = "paid"
          end
        end

        attrs
      end

      # Cancelling an entry dates it too, so that day is only the refund's when money was already given back.
      def first_refunded_at(record) = record.is_a?(PaidAmount) ? record.first_refunded_at : record.refunded_at

      def apply_full_refund_side_effects!(record, attrs, clear_group_assignment: true)
        case record
        when Golfer
          attrs[:registration_status] = "cancelled"
          record.clear_group_assignment! if clear_group_assignment && record.group_id.present?
          record.release_employee_number!
          record.raffle_tickets.where(price_cents: [0, nil]).find_each do |ticket|
            ticket.refund! unless ticket.is_winner? || ticket.payment_status == "refunded"
          end
        when Registration
          attrs[:registration_status] = "cancelled"
          attrs[:group_id] = nil if clear_group_assignment
          record.release_claimed_employee_numbers!
          record.raffle_tickets.where(price_cents: [0, nil]).find_each do |ticket|
            ticket.refund! unless ticket.is_winner? || ticket.payment_status == "refunded"
          end
        when Sponsor
          attrs[:active] = false
        end
      end

      # Canonical lock order for bridged pairs: ALWAYS lock Golfer FIRST, Registration SECOND.
      def lock_with_bridged_pair!(record)
        if record.is_a?(Registration) && record.golfer_id.present?
          golfer = Golfer.find_by(id: record.golfer_id)
          golfer&.lock!
          record.lock!
        elsif record.is_a?(Golfer)
          record.lock!
          record.registration&.lock!
        else
          record.lock!
        end
      end

      def sync_bridged_pair_refund!(record, attrs, clear_group_assignment: true)
        if record.is_a?(Golfer) && record.registration.present?
          reg = record.registration
          sync_attrs = attrs.slice(:payment_status, :registration_status, :refund_amount_cents, :refunded_at, :stripe_refund_id, :stripe_refund_ids, :refund_reason, :refunded_by_id)
          sync_attrs[:group_id] = nil if clear_group_assignment && attrs[:registration_status] == "cancelled"
          reg.update!(sync_attrs) if sync_attrs.any?
        elsif record.is_a?(Registration) && record.golfer.present?
          golfer = record.golfer
          sync_attrs = attrs.slice(:payment_status, :registration_status, :refund_amount_cents, :refunded_at, :stripe_refund_id, :stripe_refund_ids, :refund_reason, :refunded_by_id)
          golfer.clear_group_assignment! if clear_group_assignment && attrs[:registration_status] == "cancelled" && golfer.group_id.present?
          golfer.update!(sync_attrs) if sync_attrs.any?
        end
      end

      def sync_bridged_pair_dispute!(record, attrs)
        sync_attrs = attrs.slice(:payment_status, :dispute_id, :dispute_status, :dispute_amount_cents, :disputed_at, :stripe_payment_intent_id, :stripe_account_origin)
        return if sync_attrs.empty?

        if record.is_a?(Golfer) && record.registration.present?
          record.registration.update!(sync_attrs)
        elsif record.is_a?(Registration) && record.golfer.present?
          record.golfer.update!(sync_attrs)
        end
      end

      def normalize_refund_map(record)
        raw = record.stripe_refund_ids.is_a?(Hash) ? record.stripe_refund_ids : {}
        normalized = {}

        raw.each do |k, v|
          key = k.to_s
          if key == OFFLINE_KEY || key == CHARGE_FLOOR_KEY
            normalized[key] = v.to_i
          elsif key == OPS_KEY
            normalized[key] = v.is_a?(Hash) ? v.deep_stringify_keys : {}
          elsif v.is_a?(Hash)
            normalized[key] = {
              "amount" => (v["amount"] || v[:amount]).to_i,
              "status" => (v["status"] || v[:status] || "succeeded").to_s.downcase
            }
          else
            # Backward-compatible read of plain integer `{ "re_123" => 4000 }`
            normalized[key] = { "amount" => v.to_i, "status" => "succeeded" }
          end
        end

        normalized
      end

      def record_operation!(refund_map, op_key, amount_cents:, refund_id:, status:)
        return if op_key.blank?

        refund_map[OPS_KEY] ||= {}
        refund_map[OPS_KEY][op_key.to_s] = {
          "amount_cents" => amount_cents.to_i,
          "refund_id" => refund_id,
          "status" => status.to_s
        }.compact
      end

      def consume_charge_floor!(refund_map, amount_cents)
        floor = refund_map[CHARGE_FLOOR_KEY].to_i
        return if floor <= 0 || amount_cents.to_i <= 0

        remaining = floor - amount_cents.to_i
        if remaining.positive?
          refund_map[CHARGE_FLOOR_KEY] = remaining
        else
          refund_map.delete(CHARGE_FLOOR_KEY)
        end
      end

      def active_stripe_total(refund_map)
        total = 0
        refund_map.each do |k, v|
          next if RESERVED_KEYS.include?(k)
          next unless v.is_a?(Hash)
          next if REVERSED_REFUND_STATUSES.include?(v["status"])

          total += v["amount"].to_i
        end
        total
      end

      def tombstoned_stripe_total(refund_map)
        total = 0
        refund_map.each do |k, v|
          next if RESERVED_KEYS.include?(k)
          next unless v.is_a?(Hash)
          next unless REVERSED_REFUND_STATUSES.include?(v["status"])

          total += v["amount"].to_i
        end
        total
      end

      # Total refunded cents = explicit offline refunds + identified active Stripe refunds + remaining unidentified anonymous floor.
      def compute_total_from_map(refund_map)
        refund_map[OFFLINE_KEY].to_i + active_stripe_total(refund_map) + refund_map[CHARGE_FLOOR_KEY].to_i
      end

      def any_reversed_refunds?(refund_map)
        refund_map.any? do |k, v|
          next false if RESERVED_KEYS.include?(k)

          v.is_a?(Hash) && REVERSED_REFUND_STATUSES.include?(v["status"])
        end
      end

      def active_stripe_refund_keys(refund_map)
        refund_map.each_with_object([]) do |(k, v), acc|
          next if RESERVED_KEYS.include?(k)
          next unless v.is_a?(Hash)
          next if REVERSED_REFUND_STATUSES.include?(v["status"])

          acc << k
        end
      end

      def raffle_batch_binding_matches?(locked, payment_intent_id:, account_origin:)
        return false if payment_intent_id.blank? || account_origin.blank?

        locked.all? do |t|
          t.stripe_payment_intent_id.present? &&
            t.stripe_payment_intent_id == payment_intent_id &&
            t.respond_to?(:stripe_account_origin) &&
            t.stripe_account_origin.present? &&
            t.stripe_account_origin == account_origin
        end
      end

      # A second payment for an entry is kept on its own attempt. Refunding or disputing it must not
      # touch the entry, which was paid some other way.
      def extra_payment?(payment_intent_id, scope_organization_id, refunded_cents: nil, failed_refund_id: nil)
        return false if payment_intent_id.blank?

        extra = PaymentAttempt.where(payment_intent_id: payment_intent_id, review_reason: %w[second_payment entry_removed])
        extra = extra.where(organization_id: scope_organization_id) if scope_organization_id.present?
        return false unless extra.exists?

        # A refund that failed left the money with the organizer, so the payment goes back on their list. Notices can
        # arrive late and out of order, so after that only the organizer takes it off.
        if failed_refund_id
          failure = "Stripe refund #{failed_refund_id} failed"
          extra.where("problem IS DISTINCT FROM ?", failure)
               .update_all(refunded_cents: 0, reviewed_at: nil, problem: failure, problem_at: Time.current, updated_at: Time.current)
        elsif refunded_cents
          extra.where(problem: nil).update_all(refunded_cents: refunded_cents, updated_at: Time.current)
        end
        true
      end

      def find_matching_records(payment_intent_id:, metadata:, scope_organization_id:)
        matches = []
        seen = Set.new
        matched_golfer_ids = Set.new

        add_match = lambda do |record, from_metadata: false|
          return unless record

          # Never let metadata fallback bind to a record already bound to a DIFFERENT PaymentIntent.
          if from_metadata && payment_intent_id.present? &&
             record.respond_to?(:stripe_payment_intent_id) &&
             record.stripe_payment_intent_id.present? &&
             record.stripe_payment_intent_id != payment_intent_id
            Rails.logger.warn("Stripe webhook metadata fallback skipped #{record.class.name}##{record.id}: bound to different payment_intent")
            return
          end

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
          scoped_donations(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each { |r| add_match.call(r) }
          scoped_golfers(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each { |r| add_match.call(r) }
          scoped_registrations(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each { |r| add_match.call(r) }
          scoped_sponsors(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).find_each { |r| add_match.call(r) }

          raffle_batch = scoped_raffle_tickets(scope_organization_id).where(stripe_payment_intent_id: payment_intent_id).to_a
          matches << raffle_batch if raffle_batch.any?
        end

        # Out-of-order fallback via PaymentIntent/Charge metadata when checkout.session.completed has not landed yet
        if matches.empty? && metadata.present?
          donation_id = metadata_value(metadata, :donation_id)
          add_match.call(scoped_donations(scope_organization_id).find_by(id: donation_id), from_metadata: true) if donation_id.present?

          sponsor_id = metadata_value(metadata, :sponsor_id)
          add_match.call(scoped_sponsors(scope_organization_id).find_by(id: sponsor_id), from_metadata: true) if sponsor_id.present?

          registration_id = metadata_value(metadata, :registration_id)
          add_match.call(scoped_registrations(scope_organization_id).find_by(id: registration_id), from_metadata: true) if registration_id.present?

          golfer_id = metadata_value(metadata, :golfer_id)
          add_match.call(scoped_golfers(scope_organization_id).find_by(id: golfer_id), from_metadata: true) if golfer_id.present?
        end

        matches
      end

      def allowed_for_webhook_context?(record, scope_organization_id:, expected_mode:, account_origin:, payment_intent_id:, metadata:)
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
        origin = sample.respond_to?(:stripe_account_origin) ? sample.stripe_account_origin.to_s : ""
        exact_intent_match = payment_intent_id.present? &&
                             sample.respond_to?(:stripe_payment_intent_id) &&
                             sample.stripe_payment_intent_id == payment_intent_id
        # Platform Stripe credentials remain active even if an org later switches to offline/client_processor,
        # so exact-intent + platform-origin webhooks still reconcile historical platform charges.
        # (Leaving client_processor clears webhook_endpoint_token and client secrets by design.)
        bound_platform_payment = expected_mode == "platform_collect" &&
                                 exact_intent_match &&
                                 origin.start_with?("platform_")
        if expected_mode.present? && !bound_platform_payment && payment_config.payment_mode != expected_mode
          Rails.logger.warn("Stripe webhook mode mismatch for #{sample.class.name}##{sample.id} org #{org.id} (expected #{expected_mode}, got #{payment_config.payment_mode}); ignoring")
          return false
        end

        if sample.respond_to?(:stripe_payment_intent_id) && payment_intent_id.present? &&
           sample.stripe_payment_intent_id.present? && sample.stripe_payment_intent_id != payment_intent_id
          Rails.logger.warn("Stripe webhook payment_intent mismatch for #{sample.class.name}##{sample.id}; ignoring")
          return false
        end

        if sample.respond_to?(:stripe_account_origin) && sample.stripe_account_origin.present?
          origin = sample.stripe_account_origin.to_s
          return false if expected_mode == "platform_collect" && (origin.start_with?("client_processor:") || origin.start_with?("legacy_"))
          return false if expected_mode == "client_processor" && origin.start_with?("platform_")
          return false if account_origin.present? && origin != account_origin
        end

        true
      end

      # Re-verified strictly AFTER acquiring `record.lock!` inside the write transaction.
      def binding_matches_under_lock?(record, payment_intent_id:, account_origin:)
        if payment_intent_id.present? && record.respond_to?(:stripe_payment_intent_id) &&
           record.stripe_payment_intent_id.present? && record.stripe_payment_intent_id != payment_intent_id
          Rails.logger.warn("Stripe webhook under-lock payment_intent mismatch for #{record.class.name}##{record.id}; ignoring")
          return false
        end

        if account_origin.present? && record.respond_to?(:stripe_account_origin) &&
           record.stripe_account_origin.present? && record.stripe_account_origin != account_origin
          Rails.logger.warn("Stripe webhook under-lock account_origin mismatch for #{record.class.name}##{record.id}; ignoring")
          return false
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

      # Prefer recorded gross, then Stripe's actual `charge.amount` (`fallback`), and only fall back
      # to entry_fee / tier price when neither is present (prevents misclassifying add-on charges!).
      def record_charge_cents(record, fallback: 0)
        case record
        when Donation
          val = record.amount_cents.to_i
          val.positive? ? val : fallback.to_i
        when Golfer
          val = record.charged_cents.to_i
          return val if val.positive?
          return fallback.to_i if fallback.to_i.positive?

          record.tournament&.entry_fee.to_i
        when Registration
          val = record.charged_cents.to_i
          return val if val.positive?
          return fallback.to_i if fallback.to_i.positive?

          record.expected_entry_fee_cents + record.add_ons_total_cents
        when Sponsor
          val = record.payment_amount_cents.to_i
          return val if val.positive?
          return fallback.to_i if fallback.to_i.positive?

          record.sponsor_tier&.price_cents.to_i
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

      def dispute_transition_blocked?(current_status, incoming_status, resolved_won:)
        return true if !resolved_won && WON_DISPUTE_STATUSES.include?(incoming_status)
        return false unless TERMINAL_DISPUTE_STATUSES.include?(current_status)
        return false if current_status == "lost" && incoming_status == "won" && resolved_won

        true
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
