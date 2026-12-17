# frozen_string_literal: true

require "test_helper"
require "delegate"

class TenantRlsRoleTest < ActiveSupport::TestCase
  test "role setup recovers from a stale existence check and applies login and grants" do
    connection = ActiveRecord::Base.connection
    role_name = "hafagolf_role_test_#{SecureRandom.hex(8)}"
    TenantRls.setup_app_role!(connection, role_name: role_name)
    connection.execute("REVOKE SELECT ON TABLE public.tournaments FROM #{connection.quote_column_name(role_name)}")
    assert_equal false, connection.select_value("SELECT has_table_privilege(#{connection.quote(role_name)}, 'public.tournaments', 'SELECT')")

    # Simulate a worker that checked pg_roles before the other worker created the role.
    stale_connection = SimpleDelegator.new(connection)
    def stale_connection.select_value(...)
      nil
    end

    TenantRls.setup_app_role!(stale_connection, role_name: role_name, password: "test'password")

    role = connection.select_one(<<~SQL)
      SELECT rolcanlogin, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole,
             has_table_privilege(rolname, 'public.tournaments', 'SELECT') AS table_select
      FROM pg_roles WHERE rolname = #{connection.quote(role_name)}
    SQL
    assert_equal [true, false, false, false, false, true],
      role.values_at("rolcanlogin", "rolsuper", "rolbypassrls", "rolcreatedb", "rolcreaterole", "table_select")
  end
end
