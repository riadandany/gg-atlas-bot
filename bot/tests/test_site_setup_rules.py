from site_setup_rules import ACTIONS, parse_setup_request
from azkar_rules import AZKAR, INTERVALS_MINUTES, azkar_at, interval_minutes


def test_arabic_request_maps_to_only_named_features():
    assert parse_setup_request("فعل التذاكر والسجلات") == ("do_logs", "do_tickets")
    assert parse_setup_request("جهّز الأذكار والمستويات") == ("do_azkar", "do_levels")


def test_all_aliases_and_unknown_requests():
    assert parse_setup_request("all systems") == tuple(key for key, _ in ACTIONS)
    assert parse_setup_request("جهّز كل الأنظمة") == tuple(key for key, _ in ACTIONS)
    assert parse_setup_request("مرحبا") == ()
    assert parse_setup_request("") == ()
    assert parse_setup_request("catalog") == ()
    assert parse_setup_request("لا تفعّل التذاكر") == ()


def test_azkar_interval_is_bounded_and_message_rotation_is_safe():
    assert INTERVALS_MINUTES == (30, 60, 180, 720)
    assert [interval_minutes(str(value)) for value in INTERVALS_MINUTES] == list(INTERVALS_MINUTES)
    assert interval_minutes("999") == 60
    assert interval_minutes(None) == 60
    assert azkar_at(0) == azkar_at(len(AZKAR))
