"""Startup reflection safeguards; run with python3 scripts/test_workmanager_r8.py.

These are source configuration checks, not minified APK/device validation.
"""
import re
import unittest
from pathlib import Path


RULES = (Path(__file__).resolve().parents[1] / 'android/app/proguard-rules.pro').read_text()


class WorkManagerReflectionTests(unittest.TestCase):
    def assert_reflection_kept(self, class_name):
        match = re.search(
            r'^-keep(?P<modifiers>(?:,[a-z]+)*)\s+class\s+'
            + re.escape(class_name) + r'\s*\{\s*\*;\s*\}',
            RULES, re.MULTILINE,
        )
        self.assertIsNotNone(match, f'{class_name} must retain its name and members')
        if match is None:
            return
        modifiers = match.group('modifiers').split(',')
        self.assertNotIn('allowshrinking', modifiers)
        self.assertNotIn('allowobfuscation', modifiers)

    def test_database_name_used_for_room_lookup_is_preserved(self):
        self.assert_reflection_kept('androidx.work.impl.WorkDatabase')

    def test_generated_database_and_constructor_survive_release_shrinking(self):
        self.assert_reflection_kept('androidx.work.impl.WorkDatabase_Impl')


if __name__ == '__main__':
    unittest.main()