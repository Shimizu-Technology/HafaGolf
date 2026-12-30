# frozen_string_literal: true

class GolfersChannel < ApplicationCable::Channel
  # Tells everyone on the event about a changed entry. Only people who see the finances hear the amounts.
  # The rows in `payload` are serialized with `amounts: :all`.
  def self.announce(tournament_id, payload)
    ActionCable.server.broadcast("golfers_channel_#{tournament_id}_finances", payload)
    rows = payload.slice(:golfer, :registration).transform_values { |row| EntryAmounts.visible(row, :none) }
    ActionCable.server.broadcast("golfers_channel_#{tournament_id}", payload.merge(rows))
  end

  def subscribed
    return reject unless current_admin.is_a?(User)

    TenantContext.with_platform_access do
      if params[:tournament_id].present?
        tournament = Tournament.find_by(id: params[:tournament_id])
        return reject unless tournament && authorized_for_tournament?(tournament)

        stream_changes(tournament)
        return
      end

      tournaments = current_admin.accessible_tournaments.includes(:organization).select { |t| authorized_for_tournament?(t) }
      return reject if tournaments.empty?

      tournaments.each do |tournament|
        stream_changes(tournament)
      end
    end
  end

  def unsubscribed
    # Any cleanup needed when channel is unsubscribed
  end

  private

  def stream_changes(tournament)
    sees_amounts = EntryAmounts.view_for(current_admin, tournament) == :all
    stream_from "golfers_channel_#{tournament.id}#{'_finances' if sees_amounts}"
  end

  def authorized_for_tournament?(tournament)
    current_admin.can?(:check_in, organization: tournament.organization, tournament: tournament) ||
      current_admin.can?(:manage_golfers, organization: tournament.organization, tournament: tournament)
  end
end
