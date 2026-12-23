import unittest
import json
from unittest.mock import patch
from kontrol import Servo, ask, parse
from model import animate


class Tests(unittest.TestCase):
    def test_reply_formats(self):
        from kontrol import decode_reply
        prefix = '<|channel|>commentary to=developer <|constrain|>json<|message|>'
        reply = '{"yanit":"Henüz yürüyemiyorum.","hareketler":[]}'
        for raw in [prefix+reply+'\n',reply,'```json\n'+reply+'\n```']:
            self.assertEqual(decode_reply(raw), ('Henüz yürüyemiyorum.', []))
        self.assertEqual(decode_reply('Merhaba!'), ('Merhaba!', []))
        for raw in [None, '', '{"yanit":', prefix+'bozuk']:
            with self.assertRaises(ValueError):
                decode_reply(raw)

    def test_pose(self):
        from kontrol import direct
        p = [0]*5
        for text,angle in [('sol elini kaldır',90),('sol kol 60 derece dursun',60),
                           ('biraz daha yukarı',75),('15 derece indir',60)]:
            _,actions = direct(text,3,p)
            p = animate(p,actions[0],1)
            self.assertEqual(p[3],angle)
        self.assertEqual(animate(p,'Gülümse',1)[3],60)
        self.assertEqual(direct('sol kol 190 derece')[1],[])

    def test_commands(self):
        self.assertEqual(parse('Pıt, saga bak ve el salla!'), ['Sağa bak','El salla'])
        self.assertEqual(parse('el salla, dur'), ['Dur'])
        self.assertGreater(animate([0]*5,'Sol el salla',.5)[3], 100)

    @patch('kontrol.request')
    def test_bad_plan(self, http):
        reply = json.dumps(dict(yanit='test',hareketler=['start']))
        http.return_value = json.dumps(dict(choices=[dict(message=dict(content=reply))]))
        with self.assertRaises(ValueError):
            ask('deneme')

    @patch('kontrol.request')
    def test_board(self,http):
        http.side_effect = ["'X-Pit':'123abc'"]+[
            json.dumps(dict(active=on,pulse=p)) for on,p in
            [(False,1500),(True,1500),(True,1525),(True,1500),(False,1500)]]
        board = Servo()
        self.assertFalse(board.connect()['active'])
        self.assertTrue(board.send('start')['active'])
        self.assertEqual(board.send('plus')['pulse'],1525)
        self.assertEqual(board.send('minus')['pulse'],1500)
        self.assertFalse(board.send('off')['active'])
        self.assertEqual([c.args[2] for c in http.call_args_list[1:]],
                         [b'cmd=status',b'cmd=start',b'cmd=plus',b'cmd=minus',b'cmd=off'])
        self.assertEqual(http.call_args.args[3]['X-Pit'],'123abc')
        with self.assertRaises(ValueError):
            board.send('El salla')


if __name__ == '__main__':
    unittest.main()
