# frozen_string_literal: true

require "test_helper"
require "delegate"

class TenantRlsRoleTest < ActiveSupport::TestCase
  setup do
    @connection = ActiveRecord::Base.connection
    @role_name = "hafagolf_role_test_#{SecureRandom.hex(8)}"
    TenantRls.setup_app_role!(@connection, role_name: @role_name, password: "winner'password")
    @connection.execute("ALTER ROLE #{@connection.quote_column_name(@role_name)} NOLOGIN")
  end

  teardown do
    next unless @role_name && @connection.select_value("SELECT 1 FROM pg_roles WHERE rolname = #{@connection.quote(@role_name)}")

    quoted_role = @connection.quote_column_name(@role_name)
    @connection.execute("DROP OWNED BY #{quoted_role}")
    @connection.execute("DROP ROLE IF EXISTS #{quoted_role}")
  end

  test "losing a role creation race preserves the winner's login and password and applies grants" do
    @connection.execute("REVOKE SELECT ON TABLE public.tournaments FROM #{@connection.quote_column_name(@role_name)}")
    winner = role_state
    assert_equal false, winner["rolcanlogin"]
    assert_not_nil winner["rolpassword"]
    assert_equal false, winner["table_select"]

    # Simulate a worker that checked pg_roles before the other worker created the role.
    stale_connection = SimpleDelegator.new(@connection)
    def stale_connection.select_value(...)
      nil
    end

    TenantRls.setup_app_role!(stale_connection, role_name: @role_name, password: "loser'password")

    role = role_state
    assert_equal winner["rolcanlogin"], role["rolcanlogin"]
    assert winner["rolpassword"] == role["rolpassword"], "expected the winner's password verifier to be preserved"
    assert_equal true, role["table_select"]
  end

  test "role setup with a password updates login and credentials for a pre-existing role" do
    original = role_state
    assert_equal false, original["rolcanlogin"]
    assert_not_nil original["rolpassword"]

    TenantRls.setup_app_role!(@connection, role_name: @role_name, password: "replacement'password")

    role = role_state
    assert_equal [true, false, false, false, false, true],
      role.values_at("rolcanlogin", "rolsuper", "rolbypassrls", "rolcreatedb", "rolcreaterole", "table_select")
    assert_not_nil role["rolpassword"]
    assert original["rolpassword"] != role["rolpassword"], "expected the existing password verifier to be replaced"
  end

  private

  def role_state
    @connection.select_one(<<~SQL)
      SELECT rolcanlogin, rolpassword, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole,
             has_table_privilege(rolname, 'public.tournaments', 'SELECT') AS table_select
      FROM pg_authid WHERE rolname = #{@connection.quote(@role_name)}
    SQL
  end
end
