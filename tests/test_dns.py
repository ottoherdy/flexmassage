"""DNS-cachen: en uppslagning per adress, och fel sparas inte."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# Modulen läser DAGAR ur sys.argv vid import; testkörarens argument ska inte räknas.
with mock.patch.object(sys, "argv", ["flexmassage_tider.py"]):
    import flexmassage_tider as ft


class DnsCache(unittest.TestCase):
    def setUp(self):
        ft._dns.clear()
        self.addCleanup(ft._dns.clear)

    def test_one_lookup_for_many_connections(self):
        with mock.patch.object(ft, "_resolve", return_value=["adress"]) as r:
            for _ in range(300):
                self.assertEqual(ft.cached_getaddrinfo("example.test", 443, 0, 1), ["adress"])
        self.assertEqual(r.call_count, 1)

    def test_expires(self):
        with mock.patch.object(ft, "_resolve", return_value=["adress"]) as r, \
                mock.patch.object(ft.time, "monotonic", side_effect=[0, ft.DNS_TTL + 1, ft.DNS_TTL + 1]):
            ft.cached_getaddrinfo("example.test", 443)
            ft.cached_getaddrinfo("example.test", 443)
        self.assertEqual(r.call_count, 2)

    def test_failure_is_not_cached(self):
        with mock.patch.object(ft, "_resolve", side_effect=[OSError("nej"), ["adress"]]):
            with self.assertRaises(OSError):
                ft.cached_getaddrinfo("example.test", 443)
            self.assertEqual(ft.cached_getaddrinfo("example.test", 443), ["adress"])


if __name__ == "__main__":
    unittest.main()
