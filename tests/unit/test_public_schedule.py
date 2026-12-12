import importlib.util
import unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('public_schedule',Path('api/schedule.py'))
api=importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)
class PublicScheduleTests(unittest.TestCase):
    def test_real_archive(self):
        r=api.compare({})
        self.assertEqual(r['status'],'ok')
        self.assertEqual(len(r['policies']),5)
        self.assertEqual(len(r['forecast']),12)
        self.assertEqual(r['policies'][0]['saved_g'],0)
    def test_reject_invalid(self):
        with self.assertRaises(ValueError): api.compare({'case':-1})
