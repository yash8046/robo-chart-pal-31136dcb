"""Focused parser regressions; run with python3 scripts/test_audit_r8_identifiers.py."""
import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('identifier_audit', Path(__file__).with_name('audit-r8-identifiers.py'))
if spec is None or spec.loader is None:
    raise RuntimeError('Cannot load audit module')
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class MappingTests(unittest.TestCase):
    def test_inline_frame_is_not_counted_as_a_renamed_definition(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'mapping.txt'
            file.write_text('com.algo.insight.Internal -> a:\n'
                            '    1:2:void helper():10:11 -> b\n'
                            '    1:2:void caller():20 -> b\n'
                            '    boolean ready -> c\n')
            classes, members = audit.mapping_definitions(file)
            self.assertEqual(classes['com.algo.insight.Internal'], 'a')
            self.assertNotIn(('com.algo.insight.Internal', 'methods', 'helper'), members)
            self.assertEqual(members[('com.algo.insight.Internal', 'methods', 'caller')], {'b'})
            self.assertEqual(members[('com.algo.insight.Internal', 'fields', 'ready')], {'c'})

    def test_qualified_foreign_inline_frames_are_excluded(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'mapping.txt'
            file.write_text('com.algo.insight.Internal -> a:\n'
                            '    1:2:void foreign.Type.helper():10:11 -> b\n')
            _, members = audit.mapping_definitions(file)
            self.assertEqual(members, {})


if __name__ == '__main__':
    unittest.main()