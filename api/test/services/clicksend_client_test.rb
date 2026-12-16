require "test_helper"

class ClicksendClientTest < ActiveSupport::TestCase
  test "normalizes top-level success with per-message failure as failed" do
    response = {
      "response_code" => "SUCCESS",
      "response_msg" => "Messages queued.",
      "data" => {
        "messages" => [
          {
            "message_id" => "sms_failed_123",
            "status_code" => "400",
            "status_text" => "INVALID_RECIPIENT"
          }
        ]
      }
    }

    result = ClicksendClient.send(:normalize_send_response, response)

    assert_equal false, result.fetch(:success)
    assert_equal "failed", result.fetch(:status)
    assert_equal "sms_failed_123", result.fetch(:message_id)
    assert_equal "INVALID_RECIPIENT", result.fetch(:error)
  end

  test "normalizes accepted per-message response" do
    response = {
      "response_code" => "SUCCESS",
      "response_msg" => "Messages queued.",
      "data" => {
        "messages" => [
          {
            "message_id" => "sms_ok_123",
            "status_code" => "200",
            "status_text" => "Success: Message queued."
          }
        ]
      }
    }

    result = ClicksendClient.send(:normalize_send_response, response)

    assert_equal true, result.fetch(:success)
    assert_equal "accepted", result.fetch(:status)
    assert_equal "sms_ok_123", result.fetch(:message_id)
  end

  test "normalizes provider account failures as failed even with top-level success" do
    response = {
      "response_code" => "SUCCESS",
      "response_msg" => "Messages queued.",
      "data" => {
        "messages" => [
          {
            "message_id" => "sms_credit_123",
            "status_code" => "INSUFFICIENT_CREDIT",
            "status_text" => "INSUFFICIENT_CREDIT"
          }
        ]
      }
    }

    result = ClicksendClient.send(:normalize_send_response, response)

    assert_equal false, result.fetch(:success)
    assert_equal "failed", result.fetch(:status)
    assert_equal "sms_credit_123", result.fetch(:message_id)
    assert_equal "INSUFFICIENT_CREDIT", result.fetch(:error)
  end

  test "normalizes top-level success with blank message details as accepted" do
    response = {
      "response_code" => "SUCCESS",
      "response_msg" => "",
      "data" => {
        "messages" => [
          {
            "message_id" => "sms_blank_123"
          }
        ]
      }
    }

    result = ClicksendClient.send(:normalize_send_response, response)

    assert_equal true, result.fetch(:success)
    assert_equal "accepted", result.fetch(:status)
    assert_equal "sms_blank_123", result.fetch(:message_id)
  end

  test "normalizes documented per-message status field as failed" do
    response = {
      "response_code" => "SUCCESS",
      "response_msg" => "Messages queued for delivery.",
      "data" => {
        "messages" => [
          {
            "message_id" => "sms_invalid_123",
            "status" => "INVALID_RECIPIENT"
          }
        ]
      }
    }

    result = ClicksendClient.send(:normalize_send_response, response)

    assert_equal false, result.fetch(:success)
    assert_equal "failed", result.fetch(:status)
    assert_equal "sms_invalid_123", result.fetch(:message_id)
    assert_equal "INVALID_RECIPIENT", result.fetch(:provider_status_code)
  end

  test "normalizes per-message THROTTLED status as failed despite top-level queued message" do
    response = {
      "response_code" => "SUCCESS",
      "response_msg" => "Messages queued for delivery.",
      "data" => {
        "messages" => [
          {
            "message_id" => "sms_throttled_123",
            "status" => "THROTTLED"
          }
        ]
      }
    }

    result = ClicksendClient.send(:normalize_send_response, response)

    assert_equal false, result.fetch(:success)
    assert_equal "failed", result.fetch(:status)
    assert_equal "sms_throttled_123", result.fetch(:message_id)
    assert_equal "THROTTLED", result.fetch(:provider_status_code)
  end

  test "send_sms parameterizes from and source with HafaGolf defaults and 11-char truncation" do
    messages = capture_sms_requests do
      ClicksendClient.send_sms(to: "2025550123", body: "Hello")
      ENV["CLICKSEND_SENDER_ID"] = "EnvSender"
      ClicksendClient.send_sms(to: "2025550123", body: "Hello 2")
      ClicksendClient.send_sms(to: "2025550123", body: "Hello 3", from: "VeryLongSenderName", source: "custom_src")
    end

    msg1, msg2, msg3 = messages
    assert_equal "HafaGolf", msg1.fetch("from")
    assert_equal "hafagolf", msg1.fetch("source")

    assert_equal "EnvSender", msg2.fetch("from")
    assert_equal "hafagolf", msg2.fetch("source")

    assert_equal "VeryLongSen", msg3.fetch("from")
    assert_equal "custom_src", msg3.fetch("source")
  end

  test "send_sms lets ClickSend assign Guam senders by default even with a global toll-free sender" do
    messages = capture_sms_requests do
      ENV["CLICKSEND_SENDER_ID"] = "18005550123"
      ClicksendClient.send_sms(to: "(671) 555-0123", body: "Hello")
      ENV["CLICKSEND_GUAM_SENDER_ID"] = " "
      ClicksendClient.send_sms(to: "+1 671 555 0124", body: "Hello 2")
      ClicksendClient.send_sms(to: "+1 670 555 0123", body: "Hello 3")
    end

    assert_equal ["+16715550123", "+16715550124", "+16705550123"], messages.map { |message| message.fetch("to") }
    assert_not messages[0].key?("from")
    assert_not messages[1].key?("from")
    assert_equal "18005550123", messages[2].fetch("from")
  end

  test "send_sms supports a Guam-specific sender and keeps the caller's explicit override" do
    messages = capture_sms_requests do
      ENV["CLICKSEND_SENDER_ID"] = "EnvSender"
      ENV["CLICKSEND_GUAM_SENDER_ID"] = " IslandGolf "
      ClicksendClient.send_sms(to: "+16715550123", body: "Hello")
      ClicksendClient.send_sms(to: "+16715550123", body: "Hello 2", from: "EventGolf")
      ClicksendClient.send_sms(to: "+12025550123", body: "Hello 3")
    end

    assert_equal ["IslandGolf", "EventGolf", "EnvSender"], messages.map { |message| message.fetch("from") }
  end

  test "RaffleSmsService and SmsService pass organization sms_sender_id to ClicksendClient" do
    org = organizations(:org_one)
    org.update!(sms_sender_id: "RotaryGolf")
    tournament = tournaments(:tournament_one)
    ticket = tournament.raffle_tickets.create!(
      purchaser_name: "Sender Buyer",
      purchaser_phone: "+16715550123",
      price_cents: 500,
      payment_status: "paid",
      purchased_at: Time.current
    )
    prize = tournament.raffle_prizes.create!(
      name: "Putter",
      tier: "standard",
      value_cents: 15000,
      won: true,
      won_at: Time.current,
      winning_ticket: ticket,
      winner_name: "Sender Buyer",
      winner_phone: "+16715550123"
    )
    golfer = golfers(:confirmed_unpaid)

    captured_calls = []
    send_stub = lambda do |to:, body:, from: nil, source: nil|
      captured_calls << { to: to, body: body, from: from, source: source }
      { success: true, status: "accepted", message_id: "sms_sender_#{captured_calls.length}" }
    end

    with_singleton_method(ClicksendClient, :configured?, -> { true }) do
      with_singleton_method(ClicksendClient, :send_sms, send_stub) do
        RaffleSmsService.purchase_confirmation(
          tickets: [ ticket ],
          buyer_phone: "+16715550123",
          buyer_name: "Sender Buyer",
          tournament: tournament
        )
        purchase_delivery = MessageDelivery.last
        assert_equal org.id, purchase_delivery.organization_id

        RaffleSmsService.winner_notification(raffle_prize: prize)
        winner_delivery = MessageDelivery.last
        assert_equal org.id, winner_delivery.organization_id

        SmsService.send_registration_confirmation(golfer)
      end
    end

    assert_operator captured_calls.length, :>=, 3
    captured_calls.each do |call|
      assert_equal "RotaryGolf", call.fetch(:from)
    end
  end

  private

  def capture_sms_requests
    credentials = {
      "CLICKSEND_USERNAME" => "test_user",
      "CLICKSEND_API_KEY" => "test_key",
      "CLICKSEND_SENDER_ID" => nil,
      "CLICKSEND_GUAM_SENDER_ID" => nil
    }
    previous_env = ENV.to_h.slice(*credentials.keys)
    ENV.update(credentials)
    messages = []
    fake_response = Struct.new(:code, :body).new(
      "200",
      {
        "response_code" => "SUCCESS",
        "response_msg" => "Messages queued.",
        "data" => { "messages" => [ { "message_id" => "sms_param_1", "status_code" => "200", "status_text" => "Success" } ] }
      }.to_json
    )
    fake_http = Object.new
    fake_http.define_singleton_method(:use_ssl=) { |_| }
    fake_http.define_singleton_method(:open_timeout=) { |_| }
    fake_http.define_singleton_method(:read_timeout=) { |_| }
    fake_http.define_singleton_method(:request) do |request|
      messages.concat(JSON.parse(request.body).fetch("messages"))
      fake_response
    end

    with_singleton_method(Net::HTTP, :new, ->(*_) { fake_http }) { yield }
    messages
  ensure
    credentials.each_key { |key| ENV[key] = previous_env[key] }
  end

  def with_singleton_method(klass, method_name, replacement)
    original = klass.method(method_name)
    klass.define_singleton_method(method_name, &replacement)
    yield
  ensure
    klass.define_singleton_method(method_name) do |*args, **kwargs, &block|
      original.call(*args, **kwargs, &block)
    end
  end
end
