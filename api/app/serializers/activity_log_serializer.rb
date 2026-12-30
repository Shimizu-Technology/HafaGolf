class ActivityLogSerializer < ActiveModel::Serializer
  attributes :id, :action, :target_type, :target_id, :target_name,
             :details, :metadata, :created_at, :admin_name, :admin_email

  def details = visible(object.details)
  def metadata = visible(object.metadata)

  def admin_name
    object.admin_display_name
  end

  def admin_email
    object.admin&.email
  end

  def created_at
    object.created_at.in_time_zone('Guam').iso8601
  end

  private

  def visible(logged)
    view = EntryAmounts.view_for(Current.user, object.tournament, object.tournament&.organization || object.organization)
    view == :all ? logged : EntryAmounts.without_amounts(logged)
  end
end

