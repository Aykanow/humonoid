from unittest import TestCase
from unittest.mock import patch
import haber
import json


class NewsTest(TestCase):
    def test_intent(self):
        for q in ['Gündemde ne var?', 'Bugün İstanbul’da neler oldu?', 'Yapay zekâ haberleri']:
            self.assertTrue(haber.intent(q))
        for q in ['Hatırla: haberleri seviyorum', 'Bugün nasılsın?', 'Sol kol 60 derece']:
            self.assertFalse(haber.intent(q))
        self.assertEqual(haber.keywords('Bugün İstanbul’da neler oldu?'),['istanbul'])

    def test_relevance(self):
        now=haber.datetime.now(haber.TR)
        row=dict(title='İstanbul metro seferleri',summary='',source='TRT Haber',published=now.timestamp())
        old=dict(row,title='İstanbul dün',published=now.timestamp()-86400)
        unrelated=dict(row,title='Ankara yolu')
        self.assertEqual(haber.relevant([unrelated,old,row,row],['istanbul'],'Bugün İstanbul',now),[row])

    @patch('haber.request')
    def test_unverified(self,req):
        items=[dict(title='Başlık',source='TRT',date='12:00',summary='Deneme')]
        for bad in ['Yanıt [2]', '59 kişi [1]', 'atıf yok']:
            req.return_value=json.dumps(dict(choices=[dict(message=dict(content=bad))]))
            with self.assertRaises(ValueError):
                haber.summarize('soru',items,haber.datetime.now(haber.TR))

    @patch('haber.load',return_value=[])
    def test_unavailable(self,req):
        self.assertEqual(haber.research('gündem')['sources'],[])

    @patch('haber.request')
    def test_headline_is_not_an_answer(self,req):
        items=[dict(title='Kura ne zaman?',source='Örnek',date='13:00',summary='')]
        req.return_value=json.dumps(dict(choices=[dict(message=dict(content='Yarın yapılacak [1]'))]))
        self.assertEqual(haber.summarize('soru',items,haber.datetime.now(haber.TR)),'Başlık [1] Kura ne zaman?')
