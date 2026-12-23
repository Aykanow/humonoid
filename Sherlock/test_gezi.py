import unittest
from unittest.mock import patch
from gezi import find


class Maps(unittest.TestCase):
    @patch('gezi.get',return_value={'current':dict(temperature_2m=15,wind_speed_10m=8,time='2026-12-20T12:00')})
    def test_follow(self,get):
        giza=find('Mısır piramitlerine git')['place']
        result=find('Orada hava nasıl?',giza)
        self.assertEqual(result['place']['point'],giza['point'])
        self.assertIn('15 derece',result['reply'])
        self.assertLess(find('Antarktika’ya git')['place']['point'][1],-65)

    def test_other(self):
        self.assertIsNone(find('Hatırla: Tokyo hava durumu'))
        self.assertIsNone(find('sol elini kaldır'))
        self.assertTrue(find('İstanbul köprüsüne git ve trafiği kontrol et')['place']['traffic'])
        self.assertNotIn('place',find('Orada hava nasıl?'))
